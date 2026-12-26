package coach

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"
)

const (
	maxFrame = 1 << 20
	maxWire  = 8 << 20
	maxCalls = 24
	maxText  = 96000
)

var (
	errProtocol   = errors.New("invalid provider message")
	errIncomplete = errors.New("provider did not complete")
	errLimit      = errors.New("stream budget exceeded")
)

type Protocol string

const (
	Chat      Protocol = "chat"
	Responses Protocol = "responses"
)

type call struct{ ID, Name, Arguments string }
type message struct {
	text, stop string
	calls      []call
	usage      usage
}
type usage struct {
	Input      *int64 `json:"input_tokens"`
	Prompt     *int64 `json:"prompt_tokens"`
	Output     *int64 `json:"output_tokens"`
	Completion *int64 `json:"completion_tokens"`
}
type toolPart struct {
	Index    *int
	ID       *string
	Type     string
	Function struct{ Name, Arguments string }
}
type chatPart struct {
	Role      string
	Content   *string
	Reasoning *string    `json:"reasoning_content"`
	Calls     []toolPart `json:"tool_calls"`
}
type packet struct {
	Choices []struct {
		Index          *int
		Finish         *string `json:"finish_reason"`
		Delta, Message *chatPart
	}
	Usage *usage
}
type pending struct {
	name, args strings.Builder
	id, typ    string
}
type assembler struct {
	text      strings.Builder
	reasoning int
	pending   map[int]*pending
	out       message
	draft     func(string) error
}

func (a *assembler) append(s string) error {
	if s == "" {
		return nil
	}
	if a.text.Len()+len(s) > maxText {
		return errLimit
	}
	a.text.WriteString(s)
	return a.draft(a.text.String())
}

func (a *assembler) chat(b []byte, stream bool) error {
	var p packet
	if json.Unmarshal(b, &p) != nil || p.Choices == nil || len(p.Choices) > 1 {
		return errProtocol
	}
	if p.Usage != nil {
		a.out.usage = *p.Usage
	}
	if len(p.Choices) == 0 && stream {
		return nil
	}
	if len(p.Choices) != 1 || a.out.stop != "" {
		return errProtocol
	}
	c := p.Choices[0]
	part := c.Message
	if stream {
		if c.Index == nil || *c.Index != 0 {
			return errProtocol
		}
		part = c.Delta
	}
	if part == nil || part.Role != "" && part.Role != "assistant" || len(part.Calls) > maxCalls {
		return errProtocol
	}
	if part.Reasoning != nil {
		a.reasoning += len(*part.Reasoning)
		if a.reasoning > 245000 {
			return errLimit
		}
	}
	if part.Content != nil {
		if err := a.append(*part.Content); err != nil {
			return err
		}
	}
	for index, d := range part.Calls {
		if stream {
			if d.Index == nil || *d.Index < 0 || *d.Index >= maxCalls {
				return errProtocol
			}
			index = *d.Index
		}
		item := a.pending[index]
		if item == nil {
			item = &pending{}
			a.pending[index] = item
		}
		if d.ID != nil {
			if *d.ID == "" || len(*d.ID) > 256 || item.id != "" && item.id != *d.ID {
				return errProtocol
			}
			item.id = *d.ID
		}
		if d.Type != "" {
			if d.Type != "function" {
				return errProtocol
			}
			item.typ = d.Type
		}
		item.name.WriteString(d.Function.Name)
		item.args.WriteString(d.Function.Arguments)
		if item.name.Len() > 128 || item.args.Len() > 80000 {
			return errLimit
		}
	}
	if c.Finish != nil {
		if *c.Finish == "" {
			return errProtocol
		}
		a.out.stop = *c.Finish
	}
	return nil
}

func (a *assembler) finishChat() error {
	if a.out.stop == "" {
		return errIncomplete
	}
	if a.out.stop != "stop" && a.out.stop != "tool_calls" {
		return errIncomplete
	}
	if (a.out.stop == "tool_calls") != (len(a.pending) > 0) {
		return errProtocol
	}
	for i := 0; i < len(a.pending); i++ {
		v := a.pending[i]
		if v == nil || v.typ != "function" {
			return errProtocol
		}
		a.out.calls = append(a.out.calls, call{v.id, v.name.String(), v.args.String()})
	}
	a.out.text = a.text.String()
	return nil
}

// Only response.completed owns the canonical output. Item deltas, including
// function arguments and reasoning, never dispatch a tool or become evidence.
func (a *assembler) responses(b []byte, kind string) error {
	var r struct {
		Status string
		Usage  usage
		Output []struct {
			Type, Status, Role, Name, Arguments string
			CallID                              string `json:"call_id"`
			Content                             []struct{ Type, Text string }
		}
	}
	if json.Unmarshal(b, &r) != nil || kind != "" && kind != "response."+r.Status {
		return errProtocol
	}
	a.out.usage = r.Usage
	a.out.stop = r.Status
	if r.Status != "completed" {
		return errIncomplete
	}
	var public []string
	for _, o := range r.Output {
		if o.Status != "" && o.Status != "completed" {
			return errIncomplete
		}
		switch o.Type {
		case "reasoning":
			continue
		case "function_call":
			a.out.calls = append(a.out.calls, call{o.CallID, o.Name, o.Arguments})
		case "message":
			if o.Role != "assistant" || len(o.Content) > 24 {
				return errProtocol
			}
			for _, p := range o.Content {
				if p.Type != "output_text" {
					return errProtocol
				}
				public = append(public, p.Text)
			}
		default:
			return errProtocol
		}
	}
	a.out.text = strings.Join(public, "\n")
	return nil
}

func (a *assembler) stream(r io.Reader, protocol Protocol) error {
	// ScanLines strips CRLF; a blank line commits exactly one SSE event.
	lr := &io.LimitedReader{R: r, N: maxWire + 1}
	scanner := bufio.NewScanner(lr)
	scanner.Buffer(make([]byte, 4096), maxFrame+2)
	var data bytes.Buffer
	size, frames := 0, 0
	for scanner.Scan() {
		line := scanner.Bytes()
		size += len(line) + 1
		if lr.N <= 0 || size > maxFrame {
			return errLimit
		}
		if !utf8.Valid(line) {
			return errProtocol
		}
		if len(line) > 0 {
			if rest, ok := bytes.CutPrefix(line, []byte("data:")); ok {
				if data.Len() > 0 {
					data.WriteByte('\n')
				}
				data.Write(bytes.TrimPrefix(rest, []byte(" ")))
			}
			continue
		}
		size = 0
		if data.Len() == 0 {
			continue
		}
		frames++
		if frames > 32768 {
			return errLimit
		}
		frame := data.Bytes()
		data.Reset()
		if string(frame) == "[DONE]" {
			if protocol != Chat {
				return errIncomplete
			}
			return a.finishChat()
		}
		if protocol == Chat {
			if err := a.chat(frame, true); err != nil {
				return err
			}
			continue
		}
		var e struct {
			Type     string
			Delta    *string
			Response json.RawMessage
		}
		if json.Unmarshal(frame, &e) != nil || e.Type == "" {
			return errProtocol
		}
		switch e.Type {
		case "response.output_text.delta":
			if e.Delta == nil {
				return errProtocol
			}
			if err := a.append(*e.Delta); err != nil {
				return err
			}
		case "response.completed", "response.incomplete", "response.failed":
			return a.responses(e.Response, e.Type)
		case "error":
			return errIncomplete
		}
	}
	if lr.N <= 0 {
		return errLimit
	}
	return errIncomplete
}

func decode(ctx context.Context, r *http.Response, protocol Protocol, draft func(string) error) (message, error) {
	if r == nil || r.Body == nil {
		return message{}, errProtocol
	}
	defer r.Body.Close()
	// Standard HTTP transports also cancel the in-flight request via ctx.
	if r.StatusCode < 200 || r.StatusCode >= 300 {
		return message{}, errIncomplete
	}
	if err := ctx.Err(); err != nil {
		return message{}, err
	}
	a := assembler{draft: draft, pending: map[int]*pending{}}
	var err error
	if strings.Contains(r.Header.Get("Content-Type"), "text/event-stream") {
		err = a.stream(r.Body, protocol)
	} else {
		var b []byte
		b, err = io.ReadAll(io.LimitReader(r.Body, maxFrame+1))
		switch {
		case err != nil:
			err = errIncomplete
		case len(b) > maxFrame:
			err = errLimit
		case !utf8.Valid(b):
			err = errProtocol
		case protocol == Chat:
			if err = a.chat(b, false); err == nil {
				err = a.finishChat()
			}
		default:
			err = a.responses(b, "")
		}
	}
	m := a.out
	if err == nil && (len(m.text) > maxText || len(m.calls) > maxCalls) {
		err = errLimit
	}
	if err == nil && len(m.calls) == 0 && strings.TrimSpace(m.text) == "" {
		err = errIncomplete
	}
	return m, err
}
