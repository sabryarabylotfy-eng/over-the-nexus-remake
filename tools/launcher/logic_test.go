package main

import (
	"path/filepath"
	"testing"
)

func TestParsePort(t *testing.T) {
	cases := []struct {
		log  string
		want int
	}{
		{"", 0},
		{"nothing here\n", 0},
		{"2026-12-26 23:00:00  server: listening on port 8787\n", 8787},
		{"server: port=9001\n", 9001},
		{"port: 1234\nlater: port 5678\n", 5678},
		{"port: 999999\n", 0}, // out of range, ignored
	}
	for _, c := range cases {
		if got := parsePort(c.log); got != c.want {
			t.Errorf("parsePort(%q) = %d, want %d", c.log, got, c.want)
		}
	}
}

func TestGameURL(t *testing.T) {
	if got := gameURL(8787, "map.html"); got != "http://127.0.0.1:8787/map.html" {
		t.Errorf("gameURL = %q", got)
	}
	if got := gameURL(9001, ""); got != "http://127.0.0.1:9001/map.html" {
		t.Errorf("gameURL default page = %q", got)
	}
	if got := gameURL(9001, "/index.html"); got != "http://127.0.0.1:9001/index.html" {
		t.Errorf("gameURL leading slash = %q", got)
	}
}

func TestEdgeCandidates(t *testing.T) {
	got := edgeCandidates(`C:\Program Files`, `C:\Program Files (x86)`, `C:\Users\me\AppData\Local`)
	join := filepath.Join
	want := []string{
		join(`C:\Program Files (x86)`, "Microsoft", "Edge", "Application", "msedge.exe"),
		join(`C:\Program Files`, "Microsoft", "Edge", "Application", "msedge.exe"),
		join(`C:\Users\me\AppData\Local`, "Microsoft", "Edge", "Application", "msedge.exe"),
	}
	if len(got) != len(want) {
		t.Fatalf("got %d candidates, want %d", len(got), len(want))
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("candidate %d = %q, want %q", i, got[i], want[i])
		}
	}
	if n := len(edgeCandidates("", "", "")); n != 0 {
		t.Errorf("no roots should give no candidates, got %d", n)
	}
}

func TestWindowSize(t *testing.T) {
	if w, h := windowSize(1920, 1080); w != 1300 || h != 860 {
		t.Errorf("big screen = %dx%d, want 1300x860", w, h)
	}
	if w, h := windowSize(1366, 768); w != 1300 || h != 688 {
		t.Errorf("laptop = %dx%d, want 1300x688 (width fits, height is cut)", w, h)
	}
	if w, h := windowSize(320, 240); w != 640 || h != 480 {
		t.Errorf("tiny = %dx%d, want the 640x480 floor", w, h)
	}
}
