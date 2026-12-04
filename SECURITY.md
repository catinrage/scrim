# Security Policy

## Supported versions

Security fixes are applied to the latest state of the `main` branch and the most recent official release build of Scrim.

| Version | Supported |
| --- | --- |
| Latest `main` / current release | Yes |
| Older builds or unmaintained forks | No |

## Reporting a vulnerability

**Never open a public GitHub Issue, Pull Request, or Discussion for a security vulnerability.**

Please report security vulnerabilities privately using GitHub Security Advisories:

- **[Submit a private Security Advisory](https://github.com/catinrage/scrim/security/advisories/new)**

### What to include

To help reproduce and fix the issue quickly, please include:

- A clear description of the vulnerability and its potential impact.
- Affected component(s), commit hash or build version, and platform (Windows desktop, Linux desktop, browser, or dedicated server).
- Step-by-step reproduction instructions, proof-of-concept payload, script, or match replay file.
- Any suggested mitigations or patches, if you have them.

### Response expectations

- **Acknowledgement:** We aim to acknowledge new private reports within **72 hours**.
- **Triage & updates:** We will confirm reproduction, assess severity, and provide status updates as a fix is developed.
- **Coordinated disclosure:** Please keep the vulnerability confidential until a fix is released and coordinated disclosure is agreed upon.

## Security scope

We are particularly interested in vulnerabilities affecting the following boundaries:

- **Dedicated server security (`src/server/`, `src/net/`, `server/`):**
  - Authentication, admin token, or RCON bypasses.
  - Remote code execution (RCE) or arbitrary command/file access through server inputs or config handling.
  - Denial-of-service (DoS), unbounded memory/CPU exhaustion, or crashes triggered by malformed WebSocket or UDP packets.
- **QuickJS-NG scripting sandbox (`src/script/`):**
  - Sandbox escapes from server-side game scripts into the host Bun/Node runtime or filesystem.
  - Memory or CPU budget bypasses that hang or crash the host process.
- **Electron desktop shell (`desktop/`, `src/client/page-policy.ts`):**
  - IPC or preload bridge privilege escalation, prototype pollution, or arbitrary process execution.
  - `app://` custom protocol traversal, origin bypasses, or Content Security Policy (CSP) bypasses.
- **Server-authoritative integrity & fog-of-war leaks (`src/sim/field-groups.ts`, `src/sim/interest/`, `src/server/`):**
  - Leaking hidden enemy positions, fog-of-war-occluded state, server-group fields, or admin/private match metadata to unauthorized clients.
  - Client-crafted network messages that bypass server authority (e.g., teleporting, forging hits, or invoking admin/sandbox commands without authorization).

### Out of scope

- Local client-side tampering in single-player or sandbox sessions where the player controls their own local listen server.
- Vulnerabilities exclusively in upstream runtimes/libraries without a demonstrated impact on Scrim (please report those directly upstream as well).
- Social engineering, phishing, or physical access attacks.
