import { createContext, useContext } from 'react';

// Only the shell provides this value, after /auth/me has confirmed the account.
export const AdminSession = createContext(null);
export function useAdminUser() {
  return useContext(AdminSession);
}
