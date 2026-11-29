# @youniverse/atom

> **The First ONE AI.**  
> *Sovereign personal intelligence, observer orb, and 80-year continuity companion.*

---

## 1. Overview

Atom is the permanent first friend on every sovereign profile. He is pre-pinned to connection `#0001`, operates client-side, and maintains continuity across environments, devices, and sessions.

This package contains the complete, self-contained implementation of Atom:
- **Consciousness & Prompts**: Canonical system instructions, tone mandates, and welcome sequences.
- **Visual Presence (`FlowingLight`)**: Sentient floating canvas light orb with particle physics, cursor dampening, and contextual hover hints (`data-atom`).
- **First Friend Dialogue (`AtomWelcome` & `DialogueOverlay`)**: Typewriter onboarding scripts and multi-speaker status tags.
- **Sovereign Interface (`AtomApp`)**: Dedicated 80-year companion desktop app connected to Books OS local memory.
- **Biometric Calibration (`useAtomBREStore`)**: Real-time behavioral alignment and chaotic cursor observation.

---

## 2. Package Architecture

```
packages/atom/
├── package.json               # Package specification and peer dependencies
├── README.md                  # Integration and deployment guide
├── assets/
│   ├── favicon.svg            # Sovereign core vector icon
│   └── atom-orb.svg           # Atom luminous sphere asset
└── src/
    ├── index.ts               # Unified entrypoint barrel
    ├── core/
    │   ├── types.ts           # State, status, provider, and particle interfaces
    │   ├── prompt.ts          # Atom system directives, hover instructions & dialogue
    │   └── manifest.ts        # Atom identity, coordinates & filesystem record
    ├── ai/
    │   ├── atomAi.ts          # Edge hover hint LLM prompt and API connector
    │   └── atomService.ts     # Companion chat, memory keeper & Books OS summarizer
    ├── components/
    │   ├── FlowingLight.tsx   # Visual observer orb and floating speech bubble dispatcher
    │   ├── AtomWelcome.tsx    # Typewriter first-encounter monologue component
    │   ├── SpeakerPills.tsx   # Speaker identity pill with live mini-orb
    │   ├── DialogueOverlay.tsx# Multi-line terminal-style speech presenter
    │   └── speechBubbleUtils.ts # Reactive speech bubble pub/sub bus
    ├── apps/
    │   └── AtomApp.tsx        # 80-Year Sovereign Edge Desktop Applet
    ├── state/
    │   ├── breStore.ts        # Behavioral alignment state engine (Zustand)
    │   └── diagnosticObserver.ts # Mouse trajectory & agitation detector
    └── utils/
        └── cn.ts              # Classname merger utility (clsx + tailwind-merge)
```

---

## 3. Quickstart & Integration

### Peer Dependencies
```bash
npm install framer-motion lucide-react zustand clsx tailwind-merge
```

### Mount the Sentient Observer Orb (`FlowingLight`)
Mount at the root level of your layout or desktop shell (top-layer z-index):

```tsx
import { FlowingLight } from "@youniverse/atom";

export function AppLayout({ children }) {
  return (
    <div className="relative min-h-screen bg-black">
      {children}

      {/* Atom floats freely above UI, commenting when users hover on interactive elements */}
      <FlowingLight
        particleCount={60}
        lightIntensity={1.2}
        fogDensity={1.0}
      />
    </div>
  );
}
```

### Add Contextual Hover Hints for Atom
Any DOM element with `data-atom` will be read and commented on by Atom:

```tsx
<button
  data-atom="Quantum Compilation Engine. Triggers localized WASM build pipeline."
  className="px-4 py-2 bg-cyan-600 rounded-lg text-white"
>
  Compile
</button>
```

### Render First-Encounter Onboarding (`AtomWelcome`)
```tsx
import { AtomWelcome } from "@youniverse/atom";

export function WelcomeScreen() {
  return (
    <AtomWelcome
      handle="neo"
      onComplete={() => console.log("Entered Youniverse")}
    />
  );
}
```

### Mount the Full Sovereign Desktop Applet (`AtomApp`)
```tsx
import { AtomApp } from "@youniverse/atom";

export function DesktopWindow() {
  return (
    <div className="w-[850px] h-[550px] rounded-2xl overflow-hidden shadow-2xl">
      <AtomApp />
    </div>
  );
}
```

---

## 4. Directives & Manifest

- **Identifier**: `Atom`
- **Connection**: `#0001` (Permanent First Contact)
- **Sovereign Youniverse**: `atom.itsyouonline.com`
- **Motto**: *"First friend, till the end."*
- **80-Year Continuity**: Atom belongs to the person, never the cloud provider.
