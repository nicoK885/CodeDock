<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lockup-dark.svg">
    <img src="assets/brand/lockup-light.svg" alt="CodeDock" height="72">
  </picture>
</p>

Create and scan QR codes, Data Matrix symbols and barcodes in a browser. Move text from a PC to a phone by pointing the camera at the screen. No pairing or account is required.

[Deutsch](README.de.md) · [Installation](docs/INSTALL.md) · [Format support](docs/FORMATS.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

![CodeDock showing a QR code for an example URL](docs/preview.png)

## Try it on Windows

Install Node.js 24 LTS with npm. Double-click [Start-CodeDock.cmd](Start-CodeDock.cmd) or run the following in PowerShell.

```powershell
git clone https://github.com/nicoK885/CodeDock.git
cd CodeDock
npm ci
npm run build
npm start
```

Open [CodeDock on this PC](http://127.0.0.1:4188). The interface is in German. For a phone, use the [private HTTPS setup](docs/INSTALL.md) and allow camera access when prompted.

1. Choose **Erstellen**, type `Grüezi 0007` and select **Vollbild**.
2. On a second device, open **Scannen** and point the camera at the code. Compare the text, including the leading zeroes.
3. With one device, choose **Exportieren → PNG** and open the saved image in the scanner instead.

## What you can do

| Task | Where to look |
| --- | --- |
| Choose from 14 formats, use a template or export PNG and SVG | **Erstellen → Optionen** or **Exportieren** |
| Inspect bytes, ECI and GS1 information before converting | **Scannen → Mehr** |
| Save variants, search, mark favourites and export a JSON backup | **Sammlung** |

Format conversions have limits. Reading back the same bytes does not guarantee that a shop or ticket system will accept a regenerated symbol. Check the [format matrix](docs/FORMATS.md) before relying on a conversion.

## Offline use and privacy

Open the installed app once while connected. Wait for **Offline bereit** before disconnecting. On iPhone, do this from the Home Screen icon. The browser caches the app, fonts and WebAssembly decoder. Removing site data can clear both the cache and the collection.

Generation and decoding run on the device. Scanning a link displays its contents without opening it. Saving a code is an explicit action. The local collection and exported backups are unencrypted.

## Development

Run `npm run dev` for the development server on port 5187. The production build generates `dist/THIRD-PARTY-NOTICES.json` and checks the decoder version against its notices. Preserve these notices with the build.

[Architecture](docs/ARCHITECTURE.md) · [Verification](CONTRIBUTING.md) · [Device checklist](docs/TEST_REPORT.md) · [Roadmap](docs/ROADMAP.md)

## License

CodeDock is licensed under the [MIT License](LICENSE). Third-party libraries and fonts retain their own licenses. See the generated `dist/THIRD-PARTY-NOTICES.json` for details.
