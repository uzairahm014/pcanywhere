# PC Anywhere

PC Anywhere is a Windows user-session host and an iPhone-first Progressive Web App for private remote access, file management, app launching, and game streaming.

The production site includes setup, device compatibility, and downloads pages, plus the browser client at `/app/`. After the first-time network setup and device pairing, the saved Connect link can start the desktop stream with one tap.

## What is included

- **PWA:** React interface with Connect, Desktop, Gaming, Files, Apps, Terminal, and Settings screens. Search fields are normal mobile inputs, so Safari opens the iPhone keyboard when you tap them. A keyboard button opens a text-entry sheet for the streamed PC, and sends text through the authorised host clipboard.
- **Streaming client:** Browser WebSocket authentication and WebRTC session negotiation for the Sunshine WebRTC v2 protocol. Mouse, keyboard, text paste, audio/video playback, touch movement, and Bluetooth Gamepad API input are wired to the stream. The touch gamepad appears automatically when a stream is active in Gaming mode, including when Apps launches a Windows app and starts a desktop stream.
- **Windows host:** Local-only HTTP agent bound to `127.0.0.1`. It exposes authenticated drive/file operations, device pairing and revocation, app discovery/launch, running-window close requests, clipboard read/write, audit events, and a normal-user PowerShell command runner.
- **Streaming host:** Pinned Windows portable build of [Sunshine-Web-RTC](https://github.com/OpenstreamCo/Sunshine-Web-RTC), whose WebRTC transport is designed for browser-compatible media. The PC Anywhere browser client is implemented here; no code from the project’s separate browser client is redistributed.
- **Remote network:** Optional Tailscale Serve routes for HTTPS/WSS signaling and the PWA, plus a Windows Firewall rule scoped to Tailscale IPv4 and IPv6 address space for the WebRTC UDP media range. The scripts do not configure Tailscale Funnel or public port forwarding.
- **Delivery:** Vercel-ready PWA and release API, Windows host setup EXE, Windows desktop client EXE, complete source archive, separate frontend/backend source archives, SHA-256 sums, setup scripts, and user-level uninstall workflow. Windows setup offers the signed ViGEmBus gamepad fallback through its standard installer and Windows administrator approval.
- **Website:** Responsive landing and setup pages with a custom PC Anywhere logo. The downloads page reads the latest public GitHub release through `/api/releases` when deployed from a linked GitHub project on Vercel.
- **Desktop clients:** Electron clients for Windows, macOS, and Linux wrap the same remote-control frontend and connect to a Windows host. The PC host remains Windows-only.
- **Console links:** Xbox Remote Play opens Microsoft's supported browser player. PS5 opens Sony's Remote Play guide/app. Nintendo Switch has no direct connection in PC Anywhere.

## Install on Windows

1. Extract `PC-ANYWHERE-RELEASE.zip` and run `PC-ANYWHERE-SETUP.exe`. It installs under `%LOCALAPPDATA%\PCAnywhere`, adds a per-user logon start entry, and does not need administrator access for the file copy. If Tailscale is missing, setup downloads the official installer and checks its Windows publisher signature before opening it; Windows may ask you to approve installation. Setup opens Sunshine’s local page so you can create its initial private username and password.
2. PC Anywhere includes a separate portable Sunshine WebRTC profile. The installer does **not** edit or remove an existing Sunshine installation. Its WebRTC-only profile uses separate signaling, UI, and media ports, so the startup script can run it alongside the normal Sunshine service. If one of those ports is already occupied, it logs the conflict and leaves the existing process alone.
3. On the phone, install Tailscale from its official app store, sign in with the same account as the PC, and approve the phone's VPN prompt. Windows cannot silently install or approve a phone app over USB; a cable is optional.
4. When Tailscale shows both devices connected, use **Start Menu → PC Anywhere → Finish Remote Setup**. It requests Windows administrator approval for the firewall/Tailscale Serve setup. If Tailscale Serve already has routes, it stops without replacing them; merge the listed paths manually or keep your current routes.
5. The setup opens PC Anywhere with its private address filled in and a first-run screen. Scan the Tailscale download QR on the phone if needed, then tap **My phone is connected — show pairing QR** on the PC. Scan the new pairing QR on the phone and approve the Windows confirmation and Sunshine PIN prompts on the PC. The pairing QR opens the phone app with its address and pairing code filled in.
6. In Safari, use **Share → Add to Home Screen**. Open the app from the Home Screen for its standalone layout.

Pairing approvals are shown on the PC. The host stores only hashes of app bearer tokens, expires inactive device access after 30 days, and records file, app, clipboard, and terminal events. Use the Settings device list to revoke other paired phones. Windows UAC is never bypassed. Terminal commands run as the signed-in user after an in-app confirmation and are not run as administrator.

## Vercel deployment

The repository's `vercel.json` pins the Vite framework, `npm ci` install, `npm run build` command, and `dist` output directory. Set Vercel's Root Directory to the folder containing `package.json` and `vercel.json`; the deployment serves the landing page at `/`, the client at `/app/`, and the serverless health, capability, and release endpoints under `/api/`. The downloads page reads the latest assets from the linked public GitHub repository using Vercel's repository environment values. The actual Windows host API stays on your PC because it needs that PC’s drives, clipboard, applications, and interactive desktop. From the PWA, connect directly to its private Tailscale HTTPS name; the WebRTC media stream does not pass through Vercel.

Push a version tag such as `v1.1.0` to GitHub to run `.github/workflows/release.yml`. It builds the Windows host package and desktop clients on Windows, macOS, and Linux runners, then attaches the files to the GitHub release. The website's downloads page lists those release assets after it is deployed from that repository. The workflow does not sign or notarize the macOS DMG; normal macOS Gatekeeper may require a manual open approval until Apple signing credentials are configured.

The macOS DMG and Linux DEB are **desktop clients**, not Windows host installers. They let a laptop connect to an already configured Windows PC. Only the Windows host package installs the local streaming and file-management agent.

## Console connections

- **PS5:** PC Anywhere opens the official PS Remote Play page/app. For remote wake, enable Remote Play, then enable “Stay Connected to the Internet” and “Enable Turning on PS5 from Network” under Rest Mode settings. A fully powered-off PS5 cannot be started by a website. Sony's Remote Play app is required; the PS5 browser cannot host a PC Anywhere streaming server.
- **Xbox:** PC Anywhere links to [Xbox Remote Play](https://www.xbox.com/remoteplay), which supports compatible phone and laptop browsers. Enable Remote features and sign in to your Xbox account first.
- **Nintendo Switch:** There is no direct Remote Play connection or controller support in PC Anywhere. A capture card and separate input hardware would be required; that setup is not included.

## Keyboard and gamepad behavior

- Tapping an app search input focuses a real `input[type=search]`, which lets iOS present its native keyboard during the user’s tap.
- A webpage cannot open iOS’s keyboard by tapping text visible *inside* a remote video. For the streamed PC, tap the keyboard icon; enter text in the app’s text sheet and send it to the remote clipboard, where PC Anywhere pastes it into the active PC window.
- The touch gamepad becomes visible as soon as the Gaming stream receives video. Standard connected browser gamepads are also polled and forwarded when Safari exposes them. The host status API checks Sunshine's recent controller log messages as well as installed drivers, and it reports gamepad input as unconfirmed until Sunshine shows a usable driver. The touch overlay cannot make Windows games accept controller input without a supported host driver.
- When no virtual controller driver is available, Gaming offers an optional keyboard fallback: the left stick maps to WASD, the D-pad to arrows, and the face/shoulder/menu buttons to common keyboard keys. This works only for games that accept keyboard input; it does not emulate a real gamepad.
- First-time streaming has a separate Sunshine approval step. When the client displays a PIN, use the PC itself to open `https://127.0.0.1:48191`, sign in, choose PIN, and approve the device. This protects the stream pairing from remote approval by an unknown client.
- Game input reaches Windows through Sunshine’s virtual controller backend. The private profile selects all available drivers, so Sunshine prefers its maintained, licensed Virtual HID driver when present and falls back to ViGEmBus when needed. Windows setup installs ViGEmBus only if it is missing. ViGEmBus is retired upstream and supports Xbox 360/DualShock 4 only; the paid, actively maintained Virtual HID driver supports additional controller profiles. If neither backend is usable, the overlay still appears but a game may ignore its controller input; the in-app keyboard fallback works in games that accept keyboard input.

## Platform limits

- Standard Sunshine/GameStream is not a browser transport. PC Anywhere uses the separate Sunshine WebRTC fork; its WebRTC TV protocol originated for Tizen clients. The client in this repository has not been validated on the attached iPhone or against this PC’s installed Sunshine process. The automated checks cover the PWA build, host HTTP API, auth, and file flows, not live video, audio, iPhone touch, Tailscale traversal, or Windows installation.
- The fork advertises fixed 16:9 video modes (including 720p, 1080p, and 1440p), while the iPhone 13 Pro Max landscape display is wider. The client keeps the stream’s aspect ratio and uses `object-fit: contain`; some side or top bars can remain. The installer does not add or change a display driver.
- The stream starts at a fixed 30 Mbps request. The app reports measured bitrate/FPS/round-trip time and lets you choose 60/90/120 FPS, but automatic bandwidth-driven bitrate renegotiation is not implemented. The selected frame rate still depends on the Sunshine mode, iOS decoder, and network.
- Windows desktop capture runs in the logged-in user session. Multi-monitor selection, unattended sign-in, Windows lock-screen control, and UAC bypass are not included.
- Tailscale usually connects devices directly when network conditions allow; it can use a relay when peer-to-peer UDP is unavailable. The PC must be powered on and connected. No paid cloud gaming relay is part of this product.
- Large downloads use the browser’s memory-backed download path. Uploads show progress and can be cancelled.

## Release files

`npm run release` writes `PC-ANYWHERE-RELEASE.zip`, `PC-ANYWHERE-SETUP.exe`, `PC-ANYWHERE-SOURCE.zip`, `PC-ANYWHERE-FRONTEND.zip`, `PC-ANYWHERE-BACKEND.zip`, and `SHA256SUMS.txt` to `outputs/`. Any available Windows, macOS, and Linux desktop client packages are included in the release ZIP. The GitHub release workflow builds each client on its native runner and writes checksums for every published asset.

The source archives are connected: the frontend ZIP includes the React PWA and Vercel API functions; the backend ZIP is a self-contained Windows host bundle with the executable agent, web client, Sunshine stream host, verified gamepad installer, and a one-step backend setup launcher; the complete source ZIP includes both source trees, tests, and release workflows.

## Developer commands

```powershell
npm install
npm test
npm run build
npm run build:host
npm run release
npm run package:desktop:win
npm run package:desktop:mac
npm run package:desktop:linux
```

`npm run build:host` uses Node.js 26 Single Executable Applications to create the standalone Windows agent. `npm run release` verifies/downloads the pinned Sunshine archive, builds the PWA, agent EXE, setup EXE, source archives, checksums, and release ZIP. The desktop package commands build a browser client for the current platform; macOS DMG builds require macOS. The installer and Tailscale setup are intentionally not executed by the build.

The application code is MIT-licensed. The separately bundled Sunshine WebRTC archive contains its own GPL-3.0 license and notices. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
