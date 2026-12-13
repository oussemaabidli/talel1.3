const workspaceByRole = Object.freeze({
  CLIENT: '/client/',
  SELLER: '/seller/',
  HOST: '/admin/',
});

export function workspaceForRoles(roles) {
  if (!Array.isArray(roles) || roles.length !== 1) return null;
  const role = roles[0];
  return typeof role === 'string' ? workspaceByRole[role] ?? null : null;
}
