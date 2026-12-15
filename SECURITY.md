# Security and privacy

Please report a security issue privately. Use **Security → Report a vulnerability** if available. If it is unavailable, ask @nicoK885 for a private channel in a new issue with only the title “Private security contact requested”. Keep details out of public threads.

Include the commit, browser and OS versions, expected behaviour, impact and a minimal reproduction with synthetic data. Remove identifying paths, addresses, headers and screenshots of personal content. If a credential was shared, revoke it before following up.

## Running CodeDock

- Keep the server on loopback. Use [private HTTPS](docs/INSTALL.md) for a second device. Only grant camera access on a trusted origin.
- Treat decoded content as untrusted. Inspect destinations before opening them. Anyone who sees a displayed code can copy its contents.
- Saved codes and JSON backups are unencrypted. Use synthetic examples for support requests. Clearing site data does not erase downloaded files or clipboard history.
