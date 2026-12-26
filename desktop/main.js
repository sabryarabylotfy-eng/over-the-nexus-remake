// The game's window.
//
// The game itself is a page the local server serves; this is the thing that draws
// it, and it is carried in the game's own folder so nothing has to be installed on
// the machine. It is Chromium, so the map's WebGL2 and the board's CSS behave
// exactly as they do in a browser - the difference is that there is no browser:
// no address bar, no tabs, no menu, no bookmarks, nothing to close but the game.
//
// The launcher (OverTheNexus.exe) starts the server and the deck writer, waits for
// the server to answer, then starts this with OTN_URL set to the address it got.

const { app, BrowserWindow, Menu, screen, shell } = require('electron');
const path = require('node:path');

// Nothing the window writes leaves the game's own folder: the browser profile,
// its cache and its storage all live beside the exe rather than in the user's
// AppData, so the game stays one folder you can move or delete.
try {
  app.setPath('userData', path.join(__dirname, '..', 'window-data'));
} catch (e) {
  // a profile folder that cannot be set is not a reason to refuse to start
}

// And nothing the window does reaches the network. These switches turn off the
// parts of Chromium that talk to the internet on their own - component updates,
// background networking, ping tracking - so the only address the game ever uses
// is the loopback server it started itself.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('disable-sync');

// A second copy of the game is another window on the same server; the first one
// owns the single instance so the two never fight over the profile folder.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const url = process.env.OTN_URL || 'http://127.0.0.1:8787/map.html';

// The board is built for a 1280x800 play area and switches to its narrow layout
// below that, so the page gets that area even when the frame and the title bar
// take their share - and never more than the screen it is on can hold.
function windowSize() {
  let w = 1280, h = 800;
  try {
    const area = screen.getPrimaryDisplay().workAreaSize;
    if (area.width && w > area.width - 20) w = Math.max(640, area.width - 20);
    if (area.height && h > area.height - 20) h = Math.max(480, area.height - 20);
  } catch (e) {
    // no display information: the defaults are the play area anyway
  }
  return { width: w, height: h };
}

let win = null;

function createWindow() {
  const { width, height } = windowSize();
  win = new BrowserWindow({
    width,
    height,
    useContentSize: true,          // 1280x800 is the page's area, not the frame's
    backgroundColor: '#07090f',
    title: "Yu-Gi-Oh! 5D's - Over the Nexus",
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // the page is our own local server; nothing here needs Node
    },
  });

  // No menu bar at all: a game does not have File and Edit menus.
  Menu.setApplicationMenu(null);

  win.once('ready-to-show', () => win.show());
  win.loadURL(url);

  // A link out of the game opens in the user's own browser rather than replacing
  // the game's window with a web page.
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (!target.startsWith('http://127.0.0.1')) shell.openExternal(target);
    return { action: 'deny' };
  });

  // Nothing in the game navigates away from the local server.
  win.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith('http://127.0.0.1')) {
      event.preventDefault();
      shell.openExternal(target);
    }
  });

  // Zoom keys stay out of the way; the layout is built for one size.
  win.webContents.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) && ['+', '-', '=', '0'].includes(input.key)) event.preventDefault();
  });

  win.on('closed', () => { win = null; });
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(createWindow);

// Closing the window closes the game: the launcher that started this sees it exit
// and stops the server and the deck writer with it.
app.on('window-all-closed', () => app.quit());
