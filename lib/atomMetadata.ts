import type { AtomInteractionKind } from './atomInteractionState';

export interface AtomElementMetadata {
  id: string;
  type: string;
  name: string;
  purpose: string;
  actions: string[];
  workflow: string;
  permissions?: string;
  dependencies?: string;
  validationRules?: string;
  helpContent?: string;
  onboardingRelevance?: string;
}

export interface ElementProbeInput {
  atomId?: string | null;
  tagName?: string;
  inputType?: string;
  role?: string | null;
  ariaLabel?: string | null;
  ariaDescription?: string | null;
  title?: string | null;
  placeholder?: string | null;
  textContent?: string | null;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  errorMessage?: string | null;
  busy?: boolean;
}

export interface AtomElementContext {
  key: string;
  name: string;
  type: string;
  purpose: string;
  actions: string[];
  workflow: string;
  permissions?: string;
  dependencies?: string;
  validationRules?: string;
  loadingState: boolean;
  disabledState: boolean;
  errorState: string | null;
  stateSignature: string;
  source: 'registry' | 'semantic';
}

export const ATOM_METADATA_REGISTRY: Record<string, AtomElementMetadata> = {
  'gateway-at-line': {
    id: 'gateway-at-line',
    type: 'identity-input',
    name: 'Youniverse Handle (@-Line)',
    purpose: 'Claim your sovereign handle or look up an existing Youniverse portal.',
    actions: ['Type your chosen handle', 'Press Enter or Claim to check availability'],
    workflow: 'Entry into ItsYouOnline Gateway',
    validationRules: 'Letters, numbers, and hyphens only; minimum 2 characters.',
    helpContent: 'Your handle becomes @name.itsyouonline.com when you claim your Youniverse.',
    onboardingRelevance: 'Primary starting point for claiming or locating a Youniverse.',
  },
  'gateway-auth-submit': {
    id: 'gateway-auth-submit',
    type: 'action-button',
    name: 'Portal Entry Button',
    purpose: 'Submits your handle to preview, claim, or authenticate your Youniverse.',
    actions: ['Activate with Enter or click to enter the next gateway step'],
    workflow: 'Youniverse Claim or Owner Sign-In',
    dependencies: 'Requires a valid handle in the @-line input.',
  },
  'gateway-founding-link': {
    id: 'gateway-founding-link',
    type: 'navigation-link',
    name: 'Founding Memberships',
    purpose: 'Opens details about Founding Angel memberships and early supporter seats.',
    actions: ['Follow link to inspect Founding Memberships'],
    workflow: 'Platform Membership',
  },
  'gateway-discord-link': {
    id: 'gateway-discord-link',
    type: 'external-link',
    name: 'Community Discord',
    purpose: 'Opens the ItsYouOnline community Discord in a new tab.',
    actions: ['Follow link to join community conversations'],
    workflow: 'External Community Link',
  },
  'starfield-explorer-btn': {
    id: 'starfield-explorer-btn',
    type: 'accessibility-control',
    name: 'Starfield Explorer List',
    purpose: 'Provides a full keyboard- and screen-reader-accessible list of stars and constellations.',
    actions: ['Activate to select, inspect, or jump to stars without pointer precision'],
    workflow: 'Accessible Starfield Navigation',
  },
  'younique-stat-card': {
    id: 'younique-stat-card',
    type: 'dialog-card',
    name: 'Younique Star Card',
    purpose: 'Displays a star handle, constellation membership, and management actions.',
    actions: [
      'Open the public Youniverse portal',
      'Open the action menu to assign, release, or move constellations',
      'Press Escape to close',
    ],
    workflow: 'Star Inspection & Management',
    permissions: 'Constellation edits apply only to owned constellations while signed in.',
  },
  'observatory-window': {
    id: 'observatory-window',
    type: 'floating-window',
    name: 'Multiverse Observatory Window',
    purpose: 'Embeds the live ItsYouOnline Multiverse Observatory over the Starfield.',
    actions: ['Drag titlebar or use move controls', 'Minimize, maximize, or close without losing camera position'],
    workflow: 'Multiverse Observatory View',
  },
  'constellation-manager': {
    id: 'constellation-manager',
    type: 'modal-dialog',
    name: 'Constellation & Collection Manager',
    purpose: 'Create, rename, color, lay out (Circular, Spiral, Grid), and organize constellations into collections.',
    actions: ['Edit metadata', 'Apply automatic layouts', 'Move constellations between collections'],
    workflow: 'Constellation Organization',
    permissions: 'Requires authenticated owner session.',
  },
  'public-youniverse-bridge': {
    id: 'public-youniverse-bridge',
    type: 'navigation-control',
    name: 'Sovereign Bridge Orb',
    purpose: 'Connects the public face of a Youniverse to Back of House / Owner OS tools.',
    actions: ['Inspect Back of House entry', 'Enter Owner OS for your Homeverse'],
    workflow: 'Public-to-Owner Youniverse Transition',
    permissions: 'Back of House OS opens only for verified Youniverse owners.',
  },
  'owner-login-modal': {
    id: 'owner-login-modal',
    type: 'auth-dialog',
    name: 'Owner Sign-In Modal',
    purpose: 'Authenticates an owner with password, passkey, or recovery flow.',
    actions: ['Switch authentication method', 'Enter credentials', 'Press Escape to close'],
    workflow: 'Owner Authentication',
    validationRules: 'Valid email and matching credential required.',
  },
  'atom-accessibility-trigger': {
    id: 'atom-accessibility-trigger',
    type: 'accessibility-control',
    name: 'ATOM & Accessibility Controls',
    purpose: 'Customize ATOM voice, movement, contextual guidance frequency, and reduced motion.',
    actions: ['Toggle ATOM visibility', 'Mute voice', 'Pause movement', 'Replay or explain focus'],
    workflow: 'Assistive Preferences',
  },
  'atom-controls-panel': {
    id: 'atom-controls-panel',
    type: 'settings-dialog',
    name: 'ATOM Preferences Dialog',
    purpose: 'Provides accessible switches and buttons controlling how ATOM accompanies you.',
    actions: ['Enable or disable ATOM', 'Pause movement', 'Adjust commentary frequency'],
    workflow: 'Assistive Preferences',
  },
};

function normalizeText(value: string | null | undefined, maxLen = 110): string {
  if (!value) return '';
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

export function resolveElementContext(probe: ElementProbeInput): AtomElementContext | null {
  const atomId = normalizeText(probe.atomId, 80);
  const registryEntry = atomId ? ATOM_METADATA_REGISTRY[atomId] : undefined;
  const errorState = probe.invalid
    ? normalizeText(probe.errorMessage, 140) || registryEntry?.validationRules || 'Validation error reported on this control.'
    : normalizeText(probe.errorMessage, 140) || null;
  const disabledState = Boolean(probe.disabled);
  const loadingState = Boolean(probe.busy);

  if (registryEntry) {
    const stateSignature = `${registryEntry.id}|d:${disabledState ? 1 : 0}|b:${loadingState ? 1 : 0}|e:${errorState || ''}`;
    return {
      key: registryEntry.id,
      name: registryEntry.name,
      type: registryEntry.type,
      purpose: registryEntry.purpose,
      actions: registryEntry.actions,
      workflow: registryEntry.workflow,
      permissions: registryEntry.permissions,
      dependencies: registryEntry.dependencies,
      validationRules: registryEntry.validationRules,
      loadingState,
      disabledState,
      errorState,
      stateSignature,
      source: 'registry',
    };
  }

  const label =
    normalizeText(probe.ariaLabel, 72) ||
    normalizeText(probe.title, 72) ||
    normalizeText(probe.placeholder, 72) ||
    normalizeText(probe.textContent, 72);

  // Never invent explanations when an element exposes no meaningful semantic identity.
  if (!label) {
    return null;
  }

  const tag = (probe.tagName || '').toLowerCase();
  const role = (probe.role || '').toLowerCase();
  const inferredType =
    role === 'button' || tag === 'button'
      ? 'button'
      : role === 'link' || tag === 'a'
        ? 'link'
        : tag === 'input' || tag === 'textarea' || tag === 'select'
          ? `input (${probe.inputType || tag})`
          : role || tag || 'control';

  const description = normalizeText(probe.ariaDescription, 140);
  const actions: string[] = [];
  if (tag === 'input' || tag === 'textarea') {
    actions.push('Enter the requested value');
  } else if (tag === 'a' || role === 'link') {
    actions.push('Open destination');
  } else {
    actions.push('Activate control');
  }

  const purpose =
    description ||
    (tag === 'input' || tag === 'textarea'
      ? `Text entry for ${label}.`
      : tag === 'a' || role === 'link'
        ? `Navigates to ${label}.`
        : `Interactive control: ${label}.`);

  const key = `semantic:${inferredType}:${label.toLowerCase()}`;
  const stateSignature = `${key}|d:${disabledState ? 1 : 0}|b:${loadingState ? 1 : 0}|e:${errorState || ''}`;

  return {
    key,
    name: label,
    type: inferredType,
    purpose,
    actions,
    workflow: 'Interface Control',
    validationRules: probe.required ? 'Required before submitting.' : undefined,
    loadingState,
    disabledState,
    errorState,
    stateSignature,
    source: 'semantic',
  };
}

export function formatElementExplanation(
  ctx: AtomElementContext,
  kind: AtomInteractionKind,
): string {
  if (ctx.errorState || kind === 'error') {
    const detail = ctx.errorState || ctx.validationRules || 'Check the current input.';
    return `${ctx.name}: ${detail}`;
  }

  if (ctx.loadingState) {
    return `${ctx.name} is updating right now.`;
  }

  if (ctx.disabledState) {
    const dep = ctx.dependencies ? ` ${ctx.dependencies}` : '';
    return `${ctx.name} is currently unavailable.${dep}`.trim();
  }

  if (kind === 'complete') {
    return `${ctx.name} completed.`;
  }

  if (kind === 'focus' || kind === 'active') {
    const action = ctx.actions[0] ? ` ${ctx.actions[0]}.` : '';
    const perms = ctx.permissions ? ` ${ctx.permissions}` : '';
    return `${ctx.name} — ${ctx.purpose}${action}${perms}`.trim();
  }

  return `${ctx.name}: ${ctx.purpose}`;
}
