//go:build !windows

// The launcher is a Windows program: it starts the game's Windows server, waits
// for its port and opens the game's own window. This stub exists so the shared
// logic in logic.go can be tested anywhere.

package main

import "fmt"

func main() {
	fmt.Println("OverTheNexus.exe is a Windows program; build it with GOOS=windows.")
}
