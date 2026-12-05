# Third-party notices

PC Anywhere’s own source is distributed under the MIT License in `LICENSE`.

## Sunshine WebRTC

The Windows setup payload bundles the official `Sunshine-Windows-AMD64-lite.zip` asset from the latest published OpenstreamCo Sunshine-Web-RTC release. The release build verifies GitHub's published SHA-256 digest and records the exact tag, URL, and digest in `Sunshine-WebRTC-ARCHIVE.txt`.

- Releases: https://github.com/OpenstreamCo/Sunshine-Web-RTC/releases
- Source: https://github.com/OpenstreamCo/Sunshine-Web-RTC
- License: GNU General Public License v3.0, included inside the bundled archive as `LICENSE`.

The release is distributed as a separate executable and is not modified by the PC Anywhere installer. No code from OpenstreamCo’s separately licensed or unlicensed web client is copied into this project.

## ViGEmBus (optional Windows gamepad driver)

The Windows installer can offer the official ViGEmBus 1.22.0 setup for Xbox 360 gamepad emulation. Its installer is included unchanged and has a valid Nefarius Software Solutions Authenticode signature. The BSD 3-Clause license text is distributed as `ViGEmBus-LICENSE.txt`.

- Release: https://github.com/nefarius/ViGEmBus/releases/tag/v1.22.0
- Project end-of-life notice: https://docs.nefarius.at/projects/ViGEm/End-of-Life/
- Installer SHA-256: `89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a`
- Compatibility note: ViGEmBus is retired upstream and supports Xbox 360/DualShock 4 emulation. It is a fallback, not a maintained universal virtual gamepad driver. Sunshine's actively maintained Virtual HID path requires its own valid license.

## JavaScript dependencies

React, React DOM, Vite, `@vitejs/plugin-react`, Lucide, and QRCode are installed from npm according to `package-lock.json`. Their licenses and exact versions are listed in the lockfile and can be reviewed with `npm ls --all` or `npm sbom --sbom-format=spdx`.
