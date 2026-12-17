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
  atomHint?: string | null;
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
    purpose: 'Claim your free Homeverse handle or type any existing @name to step into their Youniverse.',
    actions: ['Type your chosen handle'],
    workflow: 'Entry into ItsYouOnline Gateway',
    validationRules: 'Letters, numbers, and hyphens only; minimum 2 characters.',
  },
  'gateway-founding-link': {
    id: 'gateway-founding-link',
    type: 'navigation-link',
    name: 'Founding Memberships',
    purpose: 'Explore one-time Founding Member tiers for early supporters of ItsYouOnline.',
    actions: ['Inspect Founding Memberships'],
    workflow: 'Platform Membership',
  },
  'starfield-explorer-btn': {
    id: 'starfield-explorer-btn',
    type: 'accessibility-control',
    name: 'Starfield Explorer List',
    purpose: 'Browse and jump to Homeverse stars and constellations with the keyboard.',
    actions: ['Select or jump to stars'],
    workflow: 'Accessible Starfield Navigation',
  },
  'younique-stat-card': {
    id: 'younique-stat-card',
    type: 'dialog-card',
    name: 'Younique Star Card',
    purpose: "Inspect this star's Youniverse links or manage its constellation membership.",
    actions: ['Open Youniverse portal', 'Manage constellation membership'],
    workflow: 'Star Inspection & Management',
    permissions: 'Constellation edits apply only to owned constellations while signed in.',
  },
  'observatory-window': {
    id: 'observatory-window',
    type: 'floating-window',
    name: 'Multiverse Observatory Window',
    purpose: 'Live ItsYouOnline Multiverse Observatory. Drag, resize, or minimize without losing your Starfield view.',
    actions: ['Move, resize, minimize, or close'],
    workflow: 'Multiverse Observatory View',
  },
  'constellation-manager': {
    id: 'constellation-manager',
    type: 'modal-dialog',
    name: 'Constellation & Collection Manager',
    purpose: 'Organize stars into named constellations, apply layouts, and group them into collections.',
    actions: ['Edit metadata', 'Apply layouts', 'Move constellations between collections'],
    workflow: 'Constellation Organization',
    permissions: 'Requires authenticated owner session.',
  },
  'public-youniverse-bridge': {
    id: 'public-youniverse-bridge',
    type: 'navigation-control',
    name: 'Sovereign Bridge Orb',
    purpose: "Switch between this Youniverse's public front lawn and your private Owner OS.",
    actions: ['Open Owner OS for your Homeverse'],
    workflow: 'Public-to-Owner Youniverse Transition',
    permissions: 'Back of House OS opens only for verified Youniverse owners.',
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

  const explicitHint = normalizeText(probe.atomHint, 160);
  const description = normalizeText(probe.ariaDescription, 140);
  const label =
    normalizeText(probe.ariaLabel, 72) ||
    normalizeText(probe.title, 72) ||
    normalizeText(probe.placeholder, 72) ||
    normalizeText(probe.textContent, 72);

  const labelLower = label.toLowerCase();
  const distinctHint =
    explicitHint && explicitHint.toLowerCase() !== labelLower
      ? explicitHint
      : description && description.toLowerCase() !== labelLower
        ? description
        : '';

  // Say nothing when an element has only a self-evident label and no live state or real hint.
  if (!errorState && !loadingState && !disabledState && !distinctHint) {
    return null;
  }

  const displayName = label || explicitHint || 'Control';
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

  const purpose =
    distinctHint ||
    (errorState
      ? errorState
      : loadingState
        ? `${displayName} is updating right now.`
        : `${displayName} is currently unavailable.`);

  const key = `semantic:${inferredType}:${displayName.toLowerCase()}`;
  const stateSignature = `${key}|d:${disabledState ? 1 : 0}|b:${loadingState ? 1 : 0}|e:${errorState || ''}`;

  return {
    key,
    name: displayName,
    type: inferredType,
    purpose,
    actions: [],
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
    const detail = ctx.errorState || ctx.validationRules || 'Check this field.';
    if (ctx.name && !detail.toLowerCase().includes(ctx.name.toLowerCase())) {
      return `${ctx.name}: ${detail}`;
    }
    return detail;
  }

  if (ctx.loadingState) {
    return `${ctx.name} is updating right now.`;
  }

  if (ctx.disabledState) {
    return ctx.dependencies ? `${ctx.name}: ${ctx.dependencies}` : `${ctx.name} is currently unavailable.`;
  }

  if (kind === 'complete') {
    return `${ctx.name} completed.`;
  }

  return ctx.purpose;
}
