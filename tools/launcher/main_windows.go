//go:build windows

// OverTheNexus: the game's own window, and the only thing the player starts.
//
// Double-clicking this does what the .vbs did and one thing more: it starts the
// game's server and the deck writer exactly as the .vbs does, waits for the server
// to say which port it is on, and then opens the game in a window that is part of
// the game. The window is drawn by the Chromium carried in runtime\ - nothing has
// to be installed on the machine, no browser is involved, and there is no address
// bar, no tab strip and no menu.
//
// If the carried renderer is missing or will not start, this falls back the way
// the .vbs does: Microsoft Edge in app mode, then the default browser. A player
// whose machine is unusual still gets to play.
package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows/registry"
)

const (
	coreExe     = "OverTheNexus-core.exe"
	decksExe    = "OverTheNexus-decks.exe"
	electronExe = `runtime\electron.exe`
	appDir      = "desktop"
	logName     = "OverTheNexus.log"
	windowTitle = "Yu-Gi-Oh! 5D's - Over the Nexus"
	defaultPort = 8787
	deckPort    = 8788
)

// exitNoRenderer says the carried renderer could not be started, so the caller
// should fall back to a browser window rather than leaving the player with none.
const exitNoRenderer = 3

func main() {
	base, err := os.Executable()
	if err != nil {
		os.Exit(4)
	}
	base = filepath.Dir(base)
	lg := openLog(filepath.Join(base, logName))

	core := filepath.Join(base, coreExe)
	if _, err := os.Stat(core); err != nil {
		lg.printf("launcher: %s is missing; cannot start", coreExe)
		messageBox("OverTheNexus-core.exe is missing from "+base+".\n\nUnzip the whole package again, keeping every file together.", windowTitle)
		os.Exit(4)
	}

	// Already running (a second double-click, or a server left from before): just
	// show the window on the port it is already on.
	port := 0
	stop := func() {}
	if answers(gameURL(defaultPort, "map.html")) {
		port = defaultPort
		lg.printf("launcher: the server is already answering on %d", port)
	} else {
		port, stop = startServers(lg, base)
	}

	url := gameURL(port, "map.html")
	lg.printf("launcher: opening %s", url)

	if runRenderer(lg, base, url) == exitNoRenderer {
		lg.printf("launcher: no carried renderer; opening a browser window instead")
		openBrowser(lg, url)
	}

	// One thing to close: the window is gone, so the server and the deck writer go
	// with it.
	stop()
}

// startServers starts the game's server and the deck writer, and returns the port
// the server bound. It is the same two commands the .vbs runs, with the same
// arguments, and the port is read back from the server's own log for the same
// reason: if 8787 is busy the server moves and a window on the wrong port is blank.
func startServers(lg *logFile, base string) (int, func()) {
	logPath := filepath.Join(base, logName)
	from := fileSize(logPath)

	core := exec.Command(filepath.Join(base, coreExe), "--no-browser", "--port", fmt.Sprint(defaultPort))
	core.Dir = base
	core.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
	if err := core.Start(); err != nil {
		lg.printf("launcher: could not start %s: %v", coreExe, err)
		return defaultPort, func() {}
	}
	var started []*exec.Cmd
	started = append(started, core)
	stop := func() {
		for _, c := range started {
			if c.Process != nil {
				_ = c.Process.Kill()
			}
		}
	}
	lg.printf("launcher: started %s (pid %d)", coreExe, core.Process.Pid)

	decks := filepath.Join(base, decksExe)
	if _, err := os.Stat(decks); err == nil {
		d := exec.Command(decks, "--port", fmt.Sprint(deckPort), "--dir", filepath.Join(base, "app", "decks"),
			"--idle", "3h", "--log", filepath.Join(base, logName))
		d.Dir = base
		d.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
		if err := d.Start(); err != nil {
			lg.printf("deck writer: could not start: %v", err)
		} else {
			lg.printf("launcher: started %s (pid %d)", decksExe, d.Process.Pid)
			started = append(started, d)
		}
	} else {
		lg.printf("deck writer: %s is missing; the deck editor will export files instead", decksExe)
	}

	port := 0
	for i := 0; i < 60; i++ {
		time.Sleep(250 * time.Millisecond)
		if p := parsePort(readFrom(logPath, from)); p > 0 {
			port = p
			break
		}
	}
	if port == 0 {
		port = defaultPort
		lg.printf("launcher: the server named no port; assuming %d", port)
	} else {
		lg.printf("launcher: the server is on port %d", port)
	}

	for i := 0; i < 60; i++ {
		if answers(gameURL(port, "map.html")) {
			return port, stop
		}
		time.Sleep(250 * time.Millisecond)
	}
	lg.printf("launcher: the server did not answer on %d; opening the window anyway", port)
	return port, stop
}

// runRenderer runs the carried Chromium with the game's window. It returns
// exitNoRenderer when that is not possible, so the caller can fall back.
func runRenderer(lg *logFile, base, url string) int {
	exe := filepath.Join(base, electronExe)
	if _, err := os.Stat(exe); err != nil {
		lg.printf("launcher: %s is missing (the game was probably unzipped without runtime\\)", electronExe)
		return exitNoRenderer
	}
	app := filepath.Join(base, appDir)
	if _, err := os.Stat(filepath.Join(app, "main.js")); err != nil {
		lg.printf("launcher: %s\\main.js is missing", appDir)
		return exitNoRenderer
	}

	cmd := exec.Command(exe, app)
	cmd.Dir = base
	cmd.Env = append(os.Environ(), "OTN_URL="+url)
	// Electron's own console output is not the player's business, but a failure is
	// worth a log line, so it goes to the same log the rest of the game writes.
	if f, err := os.OpenFile(filepath.Join(base, logName), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
		cmd.Stdout, cmd.Stderr = f, f
		defer f.Close()
	}
	if err := cmd.Start(); err != nil {
		lg.printf("launcher: the carried renderer would not start: %v", err)
		return exitNoRenderer
	}
	lg.printf("launcher: the game's window is up (pid %d)", cmd.Process.Pid)
	err := cmd.Wait() // returns when the player closes the window
	lg.printf("launcher: the window closed (%v); stopping the server", err)
	killTree(cmd.Process.Pid)
	return 0
}

// openBrowser is the fallback the .vbs already uses: Edge in app mode, which is a
// window with no address bar and no tabs, and failing that the default browser.
func openBrowser(lg *logFile, url string) {
	if edge := findEdge(); edge != "" {
		cmd := exec.Command(edge, "--app="+url, "--window-size=1280,800")
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
		if err := cmd.Start(); err == nil {
			lg.printf("launcher: opened Edge app mode")
			cmd.Wait()
			return
		}
		lg.printf("launcher: Edge would not open a window; using the default browser")
	}
	if err := exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start(); err != nil {
		lg.printf("launcher: no browser would open %s: %v", url, err)
		messageBox("The game's window could not open.\n\nStart the game with OverTheNexus.vbs, or open "+url+" in a browser.", windowTitle)
	}
}

// findEdge looks where Windows itself records Edge, then in its known folders.
func findEdge() string {
	for _, key := range []string{
		`SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe`,
		`SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe`,
	} {
		for _, root := range []registry.Key{registry.LOCAL_MACHINE, registry.CURRENT_USER} {
			k, err := registry.OpenKey(root, key, registry.QUERY_VALUE)
			if err != nil {
				continue
			}
			v, _, err := k.GetStringValue("")
			k.Close()
			if err == nil {
				if p := strings.Trim(strings.TrimSpace(v), `"`); fileExists(p) {
					return p
				}
			}
		}
	}
	return firstExisting(edgeCandidates(
		os.Getenv("ProgramFiles"),
		os.Getenv("ProgramFiles(x86)"),
		os.Getenv("LOCALAPPDATA"),
	))
}

func killTree(pid int) {
	// The renderer's own children (GPU, renderer processes) go with it; taskkill is
	// the one tool guaranteed to be there on a Windows machine.
	cmd := exec.Command("taskkill", "/T", "/F", "/PID", fmt.Sprint(pid))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	_ = cmd.Run()
}

// ── small helpers ────────────────────────────────────────────────────────────

type logFile struct{ path string }

func openLog(path string) *logFile { return &logFile{path: path} }

func (l *logFile) printf(format string, args ...interface{}) {
	f, err := os.OpenFile(l.path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s  %s\n", time.Now().Format("2006-01-02 15:04:05"), fmt.Sprintf(format, args...))
}

func fileSize(path string) int64 {
	if st, err := os.Stat(path); err == nil {
		return st.Size()
	}
	return 0
}

// readFrom reads only what this run appended to the log.
func readFrom(path string, from int64) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	if from > 0 {
		if _, err := f.Seek(from, io.SeekStart); err != nil {
			return ""
		}
	}
	b, err := io.ReadAll(io.LimitReader(f, 1<<20))
	if err != nil {
		return ""
	}
	return string(bytes.ToValidUTF8(b, nil))
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func answers(url string) bool {
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get(url)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	return resp.StatusCode == 200
}

func messageBox(text, title string) {
	user32 := syscall.NewLazyDLL("user32.dll")
	proc := user32.NewProc("MessageBoxW")
	t, _ := syscall.UTF16PtrFromString(text)
	c, _ := syscall.UTF16PtrFromString(title)
	proc.Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0x10) // MB_ICONERROR
}
