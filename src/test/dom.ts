import { screen } from '@testing-library/react';

/**
 * Le champ placé sous un <label> sans attribut for (cas fréquent dans les
 * formulaires du site) : on remonte au conteneur du libellé.
 */
export function field(label: string | RegExp): HTMLInputElement {
  const labels = screen.getAllByText(label, { selector: 'label' });
  const control = labels[0].parentElement?.querySelector('input,textarea,select');
  if (!control) throw new Error(`Aucun champ sous le libellé ${String(label)}`);
  return control as HTMLInputElement;
}
