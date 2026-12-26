// OverTheNexus-decks: the small local writer the deck editor saves through.
//
// The game's own server (OverTheNexus-core.exe) is a compiled binary with a fixed
// route table, so a deck-save route cannot be added to it. This companion listens
// on a second loopback port and writes what the editor sends to
// app/decks/<name>.ydk - the files the engine loads the player's and the
// opponent's decks from. It binds 127.0.0.1 only, accepts nothing but a deck name
// and .ydk text, and exits on its own after --idle of no use.
//
// Nothing here touches the network beyond the loopback port.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// A deck name becomes a file name, so it is kept to what a file name can be.
var nameOK = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)

const maxBody = 2 << 20 // a 60-card deck is a few hundred bytes; 2 MB is generous

type server struct {
	dir  string
	log  string        // the game's log file, next to the exe
	mu   sync.Mutex
	last time.Time
}

func (s *server) touch() {
	s.mu.Lock()
	s.last = time.Now()
	s.mu.Unlock()
}

func (s *server) idleFor() time.Duration {
	s.mu.Lock()
	defer s.mu.Unlock()
	return time.Since(s.last)
}

// Loopback pages only: the editor runs on the game's own port on this machine.
// A page from anywhere else is refused outright, not just left unable to read
// the answer, so no other site can overwrite a deck file.
func originAllowed(r *http.Request) bool {
	o := r.Header.Get("Origin")
	if o == "" {
		return true // not a browser fetch: curl, or a page on the same origin
	}
	host := o
	if i := strings.Index(host, "://"); i >= 0 {
		host = host[i+3:]
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	return host == "127.0.0.1" || host == "localhost" || host == "[::1]"
}

func allowOrigin(w http.ResponseWriter, r *http.Request) {
	if o := r.Header.Get("Origin"); o != "" {
		w.Header().Set("Access-Control-Allow-Origin", o)
		w.Header().Set("Vary", "Origin")
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func (s *server) handleHealth(w http.ResponseWriter, r *http.Request) {
	allowOrigin(w, r)
	abs, _ := filepath.Abs(s.dir)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "dir": abs})
}

func (s *server) handleSave(w http.ResponseWriter, r *http.Request) {
	allowOrigin(w, r)
	if r.Method == http.MethodOptions {
		w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.Header().Set("Access-Control-Max-Age", "600")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if !originAllowed(r) {
		writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "this writer only answers the game's own page"})
		return
	}
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST, OPTIONS")
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "use POST"})
		return
	}
	s.touch()

	name := strings.TrimSpace(r.URL.Query().Get("name"))
	name = strings.TrimSuffix(name, ".ydk")
	name = strings.TrimSuffix(name, ".YDK")
	if !nameOK.MatchString(name) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false,
			"error": "a deck name is letters, digits, dot, dash or underscore, up to 64 characters"})
		return
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, maxBody+1))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "could not read the deck: " + err.Error()})
		return
	}
	if len(body) > maxBody {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]any{"ok": false, "error": "the deck is larger than 2 MB"})
		return
	}
	text := strings.ReplaceAll(string(body), "\r\n", "\n")
	if !strings.Contains(text, "#main") {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "that is not a .ydk deck: no #main section"})
		return
	}
	if !strings.HasSuffix(text, "\n") {
		text += "\n"
	}

	file := filepath.Join(s.dir, name+".ydk")
	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "no deck folder: " + err.Error()})
		return
	}
	// Written beside the target and renamed over it, so a half-written deck is
	// never left where the engine would read it.
	tmp, err := os.CreateTemp(s.dir, "."+name+".*.tmp")
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "could not write the deck: " + err.Error()})
		return
	}
	tmpName := tmp.Name()
	if _, err := tmp.WriteString(text); err != nil {
		tmp.Close()
		os.Remove(tmpName)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "could not write the deck: " + err.Error()})
		return
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmpName)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "could not write the deck: " + err.Error()})
		return
	}
	os.Chmod(tmpName, 0o644)
	if err := os.Rename(tmpName, file); err != nil {
		os.Remove(tmpName)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "could not put the deck in place: " + err.Error()})
		return
	}

	// The path the player can recognise: always shown from the game folder, as
	// app/decks/<name>.ydk, however the launcher spelled the folder.
	shown := file
	if filepath.Base(filepath.Dir(file)) == "decks" && filepath.Base(filepath.Dir(filepath.Dir(file))) == "app" {
		shown = filepath.ToSlash(filepath.Join("app", "decks", filepath.Base(file)))
	} else if wd, err := os.Getwd(); err == nil {
		if rel, err := filepath.Rel(wd, file); err == nil && !strings.HasPrefix(rel, "..") {
			shown = filepath.ToSlash(rel)
		}
	}
	log.Printf("wrote %s (%d bytes)", shown, len(text))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "file": shown, "bytes": len(text)})
}


// /log is how the game's own page leaves evidence on disk. A browser page cannot
// write a file, and the duel runs in a page, so the page posts one line per event
// here and this appends it to the log the launcher and the engine already write.
// Nothing but text is accepted, the body is capped, and a request from anywhere
// but this machine is refused like the deck route.
func (s *server) handleLog(w http.ResponseWriter, r *http.Request) {
	s.touch()
	if r.Method != http.MethodPost {
		http.Error(w, "POST only", http.StatusMethodNotAllowed)
		return
	}
	if !originAllowed(r) {
		http.Error(w, "loopback pages only", http.StatusForbidden)
		return
	}
	// The page runs on the game's own port, which is a different origin from this
	// one, so the browser will not let it read the answer without this. The request
	// itself arrives either way; this is what stops the page thinking it failed.
	if o := r.Header.Get("Origin"); o != "" {
		w.Header().Set("Access-Control-Allow-Origin", o)
		w.Header().Set("Vary", "Origin")
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 8<<10))
	if err != nil {
		http.Error(w, "unreadable body", http.StatusBadRequest)
		return
	}
	text := strings.TrimSpace(string(body))
	if text == "" {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}
	if s.log != "" {
		if f, err := os.OpenFile(s.log, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
			for _, line := range strings.Split(text, "\n") {
				if line = strings.TrimSpace(line); line != "" {
					fmt.Fprintf(f, "%s  board: %s\n", time.Now().Format("2006-01-02 15:04:05"), line)
				}
			}
			f.Close()
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func main() {
	port := flag.Int("port", 8788, "loopback port to listen on")
	dir := flag.String("dir", filepath.Join("app", "decks"), "folder the .ydk files are written to")
	idle := flag.Duration("idle", 3*time.Hour, "exit after this long with no request")
	logPath := flag.String("log", "", "file the game's page appends its log lines to")
	flag.Parse()

	s := &server{dir: *dir, log: *logPath, last: time.Now()}
	mux := http.NewServeMux()
	mux.HandleFunc("/health", s.handleHealth)
	mux.HandleFunc("/save", s.handleSave)
	mux.HandleFunc("/log", s.handleLog)

	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		// Someone already answers there: say so once and leave quietly. The editor
		// falls back to exporting the file, so the game still starts.
		log.Printf("deck writer: %s is taken (%v); the editor will export files instead", addr, err)
		return
	}
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	log.Printf("deck writer on http://%s, writing %s", addr, *dir)

	go func() {
		for {
			time.Sleep(time.Minute)
			if s.idleFor() >= *idle {
				log.Printf("deck writer: idle for %s, stopping", *idle)
				srv.Close()
				return
			}
		}
	}()

	if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
		log.Printf("deck writer: %v", err)
	}
}
