# JARVIS AI

**Azerbaijani-first conversational AI and desktop automation for macOS.**

![Version](https://img.shields.io/badge/version-2.1.0-222222?style=flat-square) ![Platform](https://img.shields.io/badge/platform-macOS-222222?style=flat-square&logo=apple) ![Electron](https://img.shields.io/badge/Electron-desktop-47848F?style=flat-square&logo=electron) ![Swift](https://img.shields.io/badge/Swift-native-FA7343?style=flat-square&logo=swift) ![SQLite](https://img.shields.io/badge/SQLite-local_memory-003B57?style=flat-square&logo=sqlite)

> **Publication status:** Repository initialized. The complete v2.1 source archive is prepared but has not yet been pushed. Installation instructions will be available when the source is committed.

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

## Development evidence

The original v2.1 report records 53/53 historical automated tests passing in its Linux environment. A limited independent review passed 34 test entries; two failed due to unavailable dependencies. Physical macOS and live-account verification remain separate.

[Technical case study](https://github.com/serxan22/serxan22/blob/main/projects/jarvis-ai.md).
