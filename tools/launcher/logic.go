// The parts of the launcher that are just data handling: which port the game's
// server says it is on, what address the window should open, and where Microsoft
// Edge keeps itself on a Windows machine. None of this needs Windows, so it is
// here, in its own file, with tests that run anywhere.

package main

import (
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// The server writes the port it bound to into its own log, and the launcher reads
// it back rather than assuming one: if 8787 is busy the server moves, and a
// window pointed at the wrong port shows nothing.
var portLine = regexp.MustCompile(`(?i)port[ =:](\d+)`)

// parsePort returns the last port named in a run's log lines, or 0.
func parsePort(logText string) int {
	port := 0
	for _, m := range portLine.FindAllStringSubmatch(logText, -1) {
		if n, err := strconv.Atoi(m[1]); err == nil && n > 0 && n < 65536 {
			port = n
		}
	}
	return port
}

// gameURL is the page the window opens. The page file is spelled out so nothing
// depends on how the server redirects "/", and the port is always explicit.
func gameURL(port int, page string) string {
	if page == "" {
		page = "map.html"
	}
	return "http://127.0.0.1:" + strconv.Itoa(port) + "/" + strings.TrimPrefix(page, "/")
}

// edgeCandidates is where Edge puts itself: the two Program Files folders and the
// per-user install, in the order Windows itself would find them.
func edgeCandidates(programFiles, programFilesX86, localAppData string) []string {
	var out []string
	for _, root := range []string{programFilesX86, programFiles, localAppData} {
		if root == "" {
			continue
		}
		out = append(out, filepath.Join(root, "Microsoft", "Edge", "Application", "msedge.exe"))
	}
	return out
}

// firstExisting returns the first path that is a real file.
func firstExisting(paths []string) string {
	for _, p := range paths {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	return ""
}

// windowSize keeps the game's own 1280x800 play area when the screen can hold it,
// and never opens a window taller or wider than the screen it is on.
func windowSize(screenW, screenH int) (int, int) {
	w, h := 1300, 860 // the 1280x800 client area plus the frame around it
	if screenW > 0 && w > screenW-40 {
		w = screenW - 40
	}
	if screenH > 0 && h > screenH-80 {
		h = screenH - 80
	}
	if w < 640 {
		w = 640
	}
	if h < 480 {
		h = 480
	}
	return w, h
}
