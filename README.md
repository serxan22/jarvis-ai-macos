# JARVIS AI

**Azerbaijani-first conversational AI and desktop automation for macOS.**

![Version](https://img.shields.io/badge/version-2.1.0-222222?style=flat-square) ![Platform](https://img.shields.io/badge/macOS-13%2B-222222?style=flat-square&logo=apple) ![Electron](https://img.shields.io/badge/Electron-desktop-47848F?style=flat-square&logo=electron) ![Swift](https://img.shields.io/badge/Swift-native-FA7343?style=flat-square&logo=swift) ![SQLite](https://img.shields.io/badge/SQLite-local_memory-003B57?style=flat-square&logo=sqlite)

JARVIS is a personal AI-assisted engineering project by [Sərxan Məhəbbətli](https://github.com/serxan22), exploring natural Azerbaijani voice interaction, real-time AI and permission-aware computer automation. Version 2.1 focuses on reliability and safe recovery from failures.

## Capabilities

- Local wake-word detection, microphone gating and interruptible voice playback.
- Gemini and OpenAI real-time provider adapters; configurable language, personality and voice.
- Local command routing, SQLite memory, reminders and usage controls.
- Permission-aware browser, Finder, Notes, music and system automation; Swift native integration.
- Validated tool requests, duplicate suppression, bounded retries and cancellation.
- Redacted diagnostics, encrypted credential storage and optional authenticated LAN control.
- Staged macOS installation, launch verification, backup and rollback.

## Architecture

```mermaid
flowchart TD
    A[Microphone] --> B[Local activation / audio gate]
    B --> C{Command routing}
    C --> D[Local tools]
    C --> E[Real-time AI adapters]
    E --> F[Validated tool requests]
    F --> G[Permission checks and execution]
    G --> D
    D --> H[macOS / SQLite / integrations]
    E --> I[PCM playback queue]
    D --> I
```

Conceptual system overview. The application source lives in `app/`, native integration in `app/native/`, and automated tests in `tests/`.

## Getting started

Requires macOS 13 or later, internet access for dependency downloads, and the appropriate macOS permissions. The supplied installer targets Apple Silicon and Intel Macs; native macOS hardware and signing behavior should be validated on the target machine.

```bash
bash install.command
```

For existing installations, run `bash update.command`. To restore a previous installation, run `bash update.command --rollback`. The scripts use `~/Documents/JarvisAI` as the installation destination. Configure provider credentials inside the application rather than committing them to Git.

## Tests and reliability

The original v2.1 [test report](docs/TESTLER.md) records **53/53 automated tests passing** in its Linux environment (Node.js 24.22.3, Electron 45.6.1). This is a historical project result, not a current CI status or physical macOS verification.

```bash
npm --prefix app ci --ignore-scripts
node --test tests/*.test.mjs
```

A separate limited review using Node.js 22.16.0 passed 34 test entries; two entries failed due to missing dependencies. JavaScript and Bash syntax checks passed. The complete dependency-backed test run and physical macOS verification remain pending. The included GitHub Actions workflow is configured but has not yet run.

## Documentation

- [v2.1 installation and update notes (AZ)](docs/UPDATE-2.1.md)
- [User guide (AZ)](docs/ISTIFADE.md)
- [Computer use (AZ)](docs/COMPUTER-USE.md)
- [Original test report (AZ)](docs/TESTLER.md)
- [Security notes](SECURITY.md)

## Project status

Personal research and portfolio project. No public distribution license has been selected; third-party dependencies and assets remain subject to their respective terms. No production-readiness or independent security audit is claimed.
