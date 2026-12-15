import { AnimatePresence, motion } from 'motion/react';
import { CornerDownLeft, Languages, LogOut, Plus, Search, SunMoon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useMatch, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../api/client';
import { useQueryClient } from '@tanstack/react-query';
import { authStore } from '../auth/auth-store';
import { useI18n } from '../i18n/i18n';
import { useTheme, type ThemeChoice } from '../theme/theme';
import { boardColor } from '../ui/Avatar';
import { Glass } from '../ui/Glass';
import { fades, materialize, springs } from '../ui/motion';
import { NAVIGATION } from './navigation';
import { visitBoard } from './pins';
import { useBoards } from './use-boards';

interface Command {
  id: string;
  group: 'cards' | 'pages' | 'boards' | 'commands';
  label: string;
  hint?: string;
  icon?: JSX.Element;
  run: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onNewBoard: () => void;
}

const NEXT_THEME: Record<ThemeChoice, ThemeChoice> = { light: 'dark', dark: 'system', system: 'light' };

export function Palette({ open, onClose, onNewBoard }: Props) {
  const { t, locale, setLocale } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { choice, setChoice } = useTheme();
  const boards = useBoards();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const boardMatch = useMatch('/boards/:boardId/*');
  const boardId = boardMatch?.params.boardId;
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [query]);
  const cardHits = useQuery({
    queryKey: ['palette-cards', boardId, debounced],
    enabled: open && !!boardId && debounced.length >= 2,
    queryFn: () =>
      unwrap(
        api.GET('/api/boards/{boardId}/cards/search', {
          params: { path: { boardId: boardId as string }, query: { q: debounced, limit: '6' } as never },
        }),
      ),
    staleTime: 10_000,
  });
  const previous = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      previous.current = document.activeElement as HTMLElement | null;
      setQuery('');
      setIndex(0);
      window.requestAnimationFrame(() => input.current?.focus());
    } else {
      previous.current?.focus?.();
    }
  }, [open]);

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => navigate(to);
    const pages: Command[] = NAVIGATION.filter((item) => item.to).map((item) => ({
      id: `page-${item.id}`,
      group: 'pages',
      label: t(item.labelKey),
      hint: item.shortcut,
      icon: <item.icon size={16} aria-hidden="true" />,
      run: go(item.to as string),
    }));
    pages.push({ id: 'page-settings', group: 'pages', label: t('nav.settings'), hint: 'G S', run: go('/settings') });
    const boardItems: Command[] = (boards.data ?? []).map((board) => ({
      id: `board-${board.id}`,
      group: 'boards',
      label: board.name,
      icon: <span className="tree-dot" style={{ background: boardColor(board.id) }} aria-hidden="true" />,
      run: () => {
        visitBoard(board.id);
        navigate(`/boards/${board.id}`);
      },
    }));
    const actions: Command[] = [
      {
        id: 'new-board',
        group: 'commands',
        label: t('boards.new'),
        icon: <Plus size={16} aria-hidden="true" />,
        run: onNewBoard,
      },
      {
        id: 'theme',
        group: 'commands',
        label: `${t('nav.theme')}: ${t(`theme.${NEXT_THEME[choice]}`)}`,
        icon: <SunMoon size={16} aria-hidden="true" />,
        run: () => setChoice(NEXT_THEME[choice]),
      },
      {
        id: 'language',
        group: 'commands',
        label: `${t('nav.language')}: ${locale === 'uk' ? 'English' : 'Українська'}`,
        icon: <Languages size={16} aria-hidden="true" />,
        run: () => setLocale(locale === 'uk' ? 'en' : 'uk'),
      },
      {
        id: 'sign-out',
        group: 'commands',
        label: t('nav.signOut'),
        icon: <LogOut size={16} aria-hidden="true" />,
        run: () => {
          authStore.signOut();
          queryClient.clear();
          navigate('/login', { replace: true });
        },
      },
    ];
    const cards: Command[] = (cardHits.data?.items ?? []).map((card) => ({
      id: `card-${card.card.id}`,
      group: 'cards',
      label: card.card.title,
      icon: <Search size={16} aria-hidden="true" />,
      run: () => navigate(`/boards/${boardId}?card=${card.card.id}`),
    }));
    return [...cards, ...pages, ...boardItems, ...actions];
  }, [cardHits.data, boardId, boards.data, choice, locale, navigate, onNewBoard, queryClient, setChoice, setLocale, t]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? commands.filter((command) => command.group === 'cards' || command.label.toLowerCase().includes(needle))
      : commands;
  }, [commands, query]);

  const choose = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIndex((value) => Math.min(value + 1, shown.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex((value) => Math.max(value - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(shown[index]);
    }
  };

  let lastGroup = '';
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="palette-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={fades.quick}
          onPointerDown={onClose}
        >
          <motion.div
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-label={t('palette.title')}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={onKeyDown}
            initial={materialize.initial}
            animate={{ ...materialize.animate, transition: springs.soft }}
            exit={{ ...materialize.exit, transition: fades.quick }}
          >
            <Glass size="lg" className="palette__panel">
              <div className="palette__field">
                <Search size={16} aria-hidden="true" />
                <input
                  ref={input}
                  className="palette__input"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="palette-list"
                  aria-activedescendant={shown[index] ? `palette-${shown[index]?.id}` : undefined}
                  aria-label={t('palette.title')}
                  placeholder={t('palette.placeholder')}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setIndex(0);
                  }}
                />
              </div>
              <div id="palette-list" role="listbox" className="palette__list" aria-label={t('palette.results')}>
                {shown.length === 0 && <p className="palette__empty">{t('palette.empty', { query })}</p>}
                {shown.map((command, position) => {
                  const heading = command.group !== lastGroup;
                  lastGroup = command.group;
                  return (
                    <div key={command.id} role="presentation">
                      {heading && (
                        <div className="group-label palette__group">{t(`palette.group.${command.group}`)}</div>
                      )}
                      <div
                        id={`palette-${command.id}`}
                        role="option"
                        aria-selected={position === index}
                        className={`palette__item${position === index ? ' is-active' : ''}`}
                        onPointerMove={() => setIndex(position)}
                        onClick={() => choose(command)}
                      >
                        {command.icon ?? <span className="menu-item__gap" />}
                        <span className="palette__label">{command.label}</span>
                        {command.hint && <kbd className="nav-item__key">{command.hint}</kbd>}
                        {position === index && (
                          <CornerDownLeft size={13} aria-hidden="true" className="palette__enter" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Glass>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
