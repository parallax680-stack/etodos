import React from 'react';
import { AiCoachSharedProps, AiCoachSurface } from './AiCoachSurface';

interface AiCoachDrawerProps extends AiCoachSharedProps {
  open: boolean;
  onClose: () => void;
}

export const AiCoachDrawer: React.FC<AiCoachDrawerProps> = ({ open, onClose, ...rest }) => {
  if (!open) return null;
  return <AiCoachSurface variant="drawer" onClose={onClose} {...rest} />;
};
