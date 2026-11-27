'use client';

import { useAuth } from '@/components/auth/AuthProvider';
import { ROLES } from '@/models/constants';

/** UI-only role helpers. The server enforces permissions; this just hides what you cannot use. */
export function useRole() {
  const { user } = useAuth();
  const role = user.role;
  return {
    role,
    isManager: role === ROLES.MANAGER,
    isSupervisor: role === ROLES.SUPERVISOR,
    isStaff: role === ROLES.STAFF,
    isManagerOrSupervisor: role === ROLES.MANAGER || role === ROLES.SUPERVISOR,
    hasRole: (...roles) => roles.flat().includes(role),
  };
}
