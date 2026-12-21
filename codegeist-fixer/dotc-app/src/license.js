/**
 * Marketplace licensing.
 *
 * Enforcement is off unless the Forge variable ENFORCE_LICENSE is "true", so
 * installs shared by link (and development) keep working. Forge only sends a
 * license object for paid apps in production; when enforcement is on, a
 * missing license counts as unlicensed.
 */
export const LICENSE_MESSAGE =
  'Defenders of the Codebase needs an active subscription. Ask your Jira admin to subscribe in Admin Hub.';

export function licenseEnforced() {
  return process.env.ENFORCE_LICENSE === 'true';
}

export function licenseActive(context = {}) {
  const license = context?.license;
  if (!license || typeof license !== 'object') return false;
  // `active` is current; `isActive` is the deprecated name.
  return license.active === true || license.isActive === true;
}

/** Returns the message to show, or '' when the app may be used. */
export function licenseProblem(context = {}) {
  if (!licenseEnforced()) return '';
  return licenseActive(context) ? '' : LICENSE_MESSAGE;
}

export function assertLicensed(context = {}) {
  const problem = licenseProblem(context);
  if (problem) throw new Error(problem);
}
