import { createContext, useContext, useMemo, type ReactNode } from 'react';

export interface MediaVaultContextValue {
  publicKey: string;
  cdnBaseUrl: string;
}

const MediaVaultContext = createContext<MediaVaultContextValue | null>(null);

export interface MediaVaultProviderProps {
  publicKey: string;
  cdnBaseUrl: string;
  children: ReactNode;
}

export function MediaVaultProvider({
  publicKey,
  cdnBaseUrl,
  children,
}: MediaVaultProviderProps) {
  const value = useMemo<MediaVaultContextValue>(
    () => ({
      publicKey,
      cdnBaseUrl: cdnBaseUrl.replace(/\/+$/, ''),
    }),
    [publicKey, cdnBaseUrl],
  );

  return <MediaVaultContext.Provider value={value}>{children}</MediaVaultContext.Provider>;
}

export function useMediaVault(): MediaVaultContextValue {
  const ctx = useContext(MediaVaultContext);
  if (!ctx) {
    throw new Error('useMediaVault must be used within a <MediaVaultProvider>');
  }
  return ctx;
}
