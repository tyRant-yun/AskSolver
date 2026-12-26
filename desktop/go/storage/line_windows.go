//go:build windows && amd64

package storage

import (
	"bytes"
	"encoding/json"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

// Only the HU interchange subset used in this spike is accepted. Unsupported
// fields are rejected rather than normalized away on a round trip.
type object = map[string]any

func readValue(d *json.Decoder, depth int) (any, bool) {
	if depth > 8 {
		return nil, false
	}
	t, err := d.Token()
	if err != nil {
		return nil, false
	}
	switch t {
	case json.Delim('{'):
		m := object{}
		for d.More() {
			k, err := d.Token()
			key, ok := k.(string)
			if err != nil || !ok || key == "__proto__" {
				return nil, false
			}
			if _, found := m[key]; found {
				return nil, false
			}
			v, ok := readValue(d, depth+1)
			if !ok {
				return nil, false
			}
			m[key] = v
		}
		end, err := d.Token()
		return m, err == nil && end == json.Delim('}')
	case json.Delim('['):
		a := []any{}
		for d.More() {
			v, ok := readValue(d, depth+1)
			if !ok || len(a) == 12 {
				return nil, false
			}
			a = append(a, v)
		}
		end, err := d.Token()
		return a, err == nil && end == json.Delim(']')
	default:
		return t, true
	}
}

func card(c string) int {
	r, s := strings.IndexByte("AKQJT98765432", c[0]), strings.IndexByte("shdc", c[1])
	if r < 0 || s < 0 {
		return -1
	}
	return r*4 + s
}
func weights(v any) (map[string]float64, bool) {
	fields, ok := v.(object)
	if !ok || len(fields) > 1326 {
		return nil, false
	}
	out := make(map[string]float64, len(fields))
	for combo, w := range fields {
		n, ok := w.(float64)
		if !ok || n < 0 || n > 10000 || len(combo) != 4 || card(combo[:2]) < 0 || card(combo[:2]) >= card(combo[2:]) {
			return nil, false
		}
		out[combo] = n
	}
	return out, true
}
func validLine(raw []byte) bool {
	if len(raw) > 1<<20 || !utf8.Valid(raw) || !json.Valid(raw) {
		return false
	}
	value, ok := readValue(json.NewDecoder(bytes.NewReader(raw)), 0)
	root, _ := value.(object)
	if !ok || len(root) != 2 || root["format"] != "riverline-hu-line/1" {
		return false
	}
	line, _ := root["data"].(object)
	for k, v := range line {
		switch k {
		case "reference":
			txt, ok := v.(string)
			if !ok || strings.TrimSpace(txt) == "" || len(utf16.Encode([]rune(txt))) > 64 {
				return false
			}
		case "sizes", "anchors", "ranges", "slot":
		default:
			return false
		}
	}
	sizes, _ := line["sizes"].(object)
	if len(sizes) != 4 {
		return false
	}
	for _, k := range []string{"stack", "open", "three", "four"} {
		s, ok := sizes[k].(string)
		if !ok || len(utf16.Encode([]rune(s))) > 24 {
			return false
		}
	}
	fields, _ := line["ranges"].(object)
	if len(fields) != 6 {
		return false
	}
	r := map[string]map[string]float64{}
	for _, k := range []string{"open", "call", "three", "defend", "four", "last"} {
		w, ok := weights(fields[k])
		if !ok {
			return false
		}
		r[k] = w
	}
	slot, _ := line["slot"].(string)
	if r[slot] == nil {
		return false
	}
	for c, n := range r["call"] {
		if n+r["three"][c] > 10000 {
			return false
		}
	}
	for c, n := range r["defend"] {
		if n+r["four"][c] > r["open"][c] {
			return false
		}
	}
	for c, n := range r["four"] {
		if n > r["open"][c] {
			return false
		}
	}
	for c, n := range r["last"] {
		if n > r["three"][c] {
			return false
		}
	}
	anchors, ok := line["anchors"].(object)
	if !ok {
		return false
	}
	for slot, list := range anchors {
		a, ok := list.([]any)
		if !ok || r[slot] == nil {
			return false
		}
		for _, v := range a {
			if _, ok := weights(v); !ok {
				return false
			}
		}
	}
	return true
}
