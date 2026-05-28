import React from 'react';
import { setState, t } from '../store/appStore';
import { api } from '../utils/ipc';
import { loadVaultData } from './App';

export const VaultPicker: React.FC = () => {
  const handleOpen = async () => {
    const vaultPath = await api.openVault();
    if (vaultPath) {
      setState({ vaultPath });
      await loadVaultData(vaultPath);
    }
  };

  return (
    <div className="empty-state" style={{ height: 'calc(100vh - var(--titlebar-height))' }}>
      <div style={{ fontSize: 48, marginBottom: 8 }}>📂</div>
      <h2>{t('vault.open')}</h2>
      <p>{t('vault.select')}</p>
      <button className="btn primary" onClick={handleOpen} style={{ marginTop: 8 }}>
        {t('vault.open')}
      </button>
    </div>
  );
};
