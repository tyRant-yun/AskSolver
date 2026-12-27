//go:build windows && amd64

package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	"asksolver.local/jobs/activity"
)

func TestDesktopBudgetWire(t *testing.T) {
	a, b := net.Pipe()
	defer b.Close()
	if err := b.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		t.Fatal(err)
	}
	d := newDesktop(t.Context(), a, t.TempDir(), "", 0, 0)
	defer d.Close()
	rd := bufio.NewReader(b)
	send := func(frame string) {
		t.Helper()
		if _, e := io.WriteString(b, frame+"\n"); e != nil {
			t.Fatal(e)
		}
	}
	next := func(action string) activity.Event {
		t.Helper()
		raw, e := rd.ReadSlice('\n')
		var item activity.Event
		if e != nil || !decodeCommand(raw, &item) || item.Action != action {
			t.Fatal(string(raw), e)
		}
		return item
	}
	const first = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	send(fmt.Sprintf(`{"op":"submit","id":"%s","kind":"node-lock","priority":"background","budget":{"minBytes":1024,"maxBytes":4096,"diskBytes":64}}`, first))
	v := next("start")
	if v.Grant == nil || v.Grant.MemoryBytes != 4096 || v.Grant.CPUThreads != 1 || v.Grant.DiskBytes != 64 {
		t.Fatal("missing exact budget", v.Grant)
	}
	send(fmt.Sprintf(`{"op":"track","id":"%s","pid":99999999}`, first))
	send(fmt.Sprintf(`{"op":"finish","id":"%s","status":"succeeded"}`, first))
	send(`{"op":"submit","id":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","kind":"node-lock","priority":"normal","budget":{"minBytes":6000,"maxBytes":0}}`)
	v = next("refuse")
	if v.Reason != "ceiling" || v.Limit == nil || v.Available != 0 || v.Required != 6000 {
		t.Fatal("lost explicit limit", v)
	}
	out, _ := json.Marshal(d.snapshot())
	if strings.Contains(string(out), "99999999") || strings.Contains(string(out), "minBytes") || !strings.Contains(string(out), `"required":6000`) {
		t.Fatal("unexpected receipt")
	}
}

func TestVideoAccounting(t *testing.T) {
	got := deviceFree("1, 123\n0, 10977\n")
	if len(got) != 2 || got[1] != 123<<20 || got[0] != 10977<<20 {
		t.Fatal(got)
	}
	for _, bad := range []string{"", "1, 1100\n1, 20", "0, 5\nbroken", "3, N/A", "no GPU, 12"} {
		if len(deviceFree(bad)) != 0 {
			t.Fatal("unbound device")
		}
	}
}
