'use client';

import { useRole } from '@/hooks/useRole';

/**
 * Renders children only for the allowed roles (cosmetic: never a security control).
 *   <RoleGuard allow={[ROLES.MANAGER]}><ArchiveButton /></RoleGuard>
 */
export default function RoleGuard({ allow, fallback = null, children }) {
  const { hasRole } = useRole();
  return hasRole(allow) ? children : fallback;
}
