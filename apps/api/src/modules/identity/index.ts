/**
 * Public API of the identity module. Other modules and the composition root
 * may import only from here (enforced by dependency-cruiser).
 */
export { IdentityModule } from './identity.module.js';
export { IdentityFacade } from './application/identity-facade.js';
