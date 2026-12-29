import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderPage } from '../test/render';
import { AboutPage } from './AboutPage';
import { BecomeFranchiseePage } from './BecomeFranchiseePage';
import { CareersPage } from './CareersPage';
import { ContactPage } from './ContactPage';
import { HelpCenterPage } from './HelpCenterPage';
import { LegalNoticePage } from './LegalNoticePage';
import { PrivacyPolicyPage } from './PrivacyPolicyPage';
import { TermsPage } from './TermsPage';
import { FranchiseLoginPage } from './FranchiseLoginPage';

const pages: [string, () => React.JSX.Element, RegExp][] = [
  ['À propos', () => <AboutPage />, /À propos de Good Food/],
  ['Devenir franchisé', () => <BecomeFranchiseePage />, /Devenez franchisé/],
  ['Carrières', () => <CareersPage />, /Carrières chez Good Food/],
  ['Contact', () => <ContactPage />, /Contactez-nous/],
  ['Centre d\'aide', () => <HelpCenterPage />, /Centre d'aide/],
  ['Mentions légales', () => <LegalNoticePage />, /Mentions légales/],
  ['Confidentialité', () => <PrivacyPolicyPage />, /./],
  ['CGU', () => <TermsPage />, /./],
  ['Portail franchisé', () => <FranchiseLoginPage />, /Portail de gestion/],
];

describe('pages statiques', () => {
  it.each(pages)('%s s\'affiche avec son titre et un lien de retour', (_n, page, title) => {
    renderPage(page());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(title);
    expect(screen.getAllByRole('link').length).toBeGreaterThan(0);
  });

  it('la politique de confidentialité nomme l’IA réellement utilisée et couvre les réservations', () => {
    renderPage(<PrivacyPolicyPage />);
    const text = document.body.textContent ?? '';
    expect(text).toContain('Ollama');
    expect(text).not.toMatch(/Azure|OpenAI|Microsoft/);
    expect(text).toContain('Réservations (nom, téléphone');
    expect(text).toContain('anonymisées à la suppression du compte');
  });

  it('les pages légales ont un sommaire qui pointe vers leurs sections', () => {
    renderPage(<LegalNoticePage />);
    const nav = screen.getByRole('navigation', { name: 'Sommaire' });
    const anchors = nav.querySelectorAll('a[href^="#"]');
    expect(anchors.length).toBeGreaterThan(2);
    for (const a of anchors) {
      expect(document.getElementById(a.getAttribute('href')!.slice(1))).not.toBeNull();
    }
  });

  it('la page contact expose email et téléphone cliquables', () => {
    renderPage(<ContactPage />);
    expect(screen.getByRole('link', { name: /contact@goodfood\.fr/ }).getAttribute('href')).toBe('mailto:contact@goodfood.fr');
    expect(screen.getByRole('link', { name: /\+33 1 23 45 67 89/ }).getAttribute('href')).toBe('tel:+33123456789');
  });

  it('la FAQ déplie une seule réponse à la fois', () => {
    renderPage(<HelpCenterPage />);
    const questions = screen.getAllByRole('button').filter((b) => b.textContent?.includes('?'));
    expect(questions.length).toBeGreaterThan(3);
    const answer = /Rendez-vous dans « Mes commandes »/;
    expect(screen.queryByText(answer)).not.toBeNull();
    fireEvent.click(questions[0]);
    expect(screen.queryByText(answer)).toBeNull();
    fireEvent.click(questions[1]);
    expect(screen.queryByText(/annulée tant qu'elle n'est pas encore en préparation/)).not.toBeNull();
    fireEvent.click(questions[2]);
    expect(screen.queryByText(/annulée tant qu'elle n'est pas encore en préparation/)).toBeNull();
  });

  it('le portail franchisé redirige vers la connexion en mémorisant /portal', () => {
    renderPage(<FranchiseLoginPage />, { route: '/franchise', path: '/franchise' });
    const cta = screen.getAllByRole('button')[0];
    fireEvent.click(cta);
    expect(screen.queryByText('autre page')).not.toBeNull();
  });
});
