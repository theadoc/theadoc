// Build targets and what their hosts can do. The app is one source; each
// target is a host that runs it (see src/hosts/README.md):
//   web      the website and installable app, deployed to theadoc.de
//   desktop  theadoc-desktop, which adds native capabilities
//   dev      the web host with every view and stubbed capabilities, for working on any view locally
// A view or page lists the targets it runs on (`platforms`, default: all) and
// the capabilities it cannot work without (`requires`); a target builds it only
// when both fit.

export const targets = ['web', 'desktop', 'dev'];

/** Capabilities a host may offer; pages ask `capabilities.mjs` at run time for optional ones. */
export const capabilityNames = ['localLLM', 'fs'];

/** What each target's host can always provide. dev stubs everything so every view opens. */
export const provided = {
  web: [],
  desktop: ['fs', 'localLLM'],  // localLLM: once theadoc-desktop's backend offers it
  dev: capabilityNames,
};

/** The target this build is for: THEADOC_TARGET, default web. */
export const target = process.env.THEADOC_TARGET ?? 'web';
if (!targets.includes(target)) throw new Error(`Unknown THEADOC_TARGET ${target}; expected one of ${targets.join(', ')}`);

/** Where a target's build goes. web keeps dist/, which deploy and serve use. */
export const outputFor = name => (name === 'web' ? 'dist/' : `dist-${name}/`);

/** Checks a manifest's `platforms` and `requires`, returning them with defaults filled in. */
export function validatePlatforms({ platforms = targets.filter(name => name !== 'dev'), requires = [] } = {}) {
  const list = (value, allowed, what) => {
    if (!Array.isArray(value) || new Set(value).size !== value.length || value.some(item => !allowed.includes(item))) {
      throw new Error(`Expected ${what} from ${allowed.join(', ')}`);
    }
  };
  list(platforms, targets.filter(name => name !== 'dev'), 'platforms');
  if (!platforms.length) throw new Error('Expected at least one platform');
  list(requires, capabilityNames, 'requires');
  return { platforms, requires };
}

/** Whether `name` builds a view or page with these platforms and requirements. dev builds all. */
export function buildsOn(name, { platforms, requires }) {
  if (name === 'dev') return true;
  return platforms.includes(name) && requires.every(capability => provided[name].includes(capability));
}
