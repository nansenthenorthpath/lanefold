export interface PluralMessage {
  one: string;
  few?: string;
  many?: string;
  other: string;
}

export type Message = string | PluralMessage;

export const en = {
  'app.name': 'Lanefold',
  'app.tagline': 'Plan work in lanes. Find anything in a second.',
  'app.skipToContent': 'Skip to content',
  'nav.boards': 'Boards',
  'nav.signOut': 'Sign out',
  'nav.language': 'Language',
  'nav.theme': 'Theme',
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  'theme.system': 'System',
  'common.retry': 'Try again',
  'common.cancel': 'Cancel',
  'common.create': 'Create',
  'common.loading': 'Loading',
  'common.back': 'Back',
  'common.backToBoards': 'Back to boards',
  'common.owner': 'Owner',
  'common.editor': 'Editor',
  'common.viewer': 'Viewer',
  'error.network': 'Cannot reach the server. Check your connection and try again.',
  'error.generic': 'Something went wrong. Try again in a moment.',
  'error.unexpected.title': 'This page hit a problem',
  'login.title': 'Sign in to Lanefold',
  'login.subtitle': 'Use your work e-mail and password.',
  'login.email': 'E-mail',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.submitting': 'Signing in',
  'login.invalid': 'The e-mail or password is not correct.',
  'login.demoHint': 'Demo account: olena.shevchenko@example.com, password Password123!',
  'validation.emailRequired': 'Enter your e-mail',
  'validation.emailInvalid': 'Enter a valid e-mail address',
  'validation.passwordRequired': 'Enter your password',
  'validation.nameRequired': 'Enter a name',
  'validation.nameTooLong': 'Use at most 120 characters',
  'boards.title': 'Boards',
  'boards.subtitle': 'Pick a board or start a new one.',
  'boards.new': 'New board',
  'boards.newTitle': 'Create a board',
  'boards.nameLabel': 'Board name',
  'boards.namePlaceholder': 'For example, Product roadmap',
  'boards.empty.title': 'No boards yet',
  'boards.empty.body': 'Create your first board to start planning work in lanes.',
  'boards.error.title': 'Boards did not load',
  'boards.members': { one: '{count} member', other: '{count} members' },
  'board.error.title': 'The board did not load',
  'board.columns': { one: '{count} column', other: '{count} columns' },
  'board.cards': { one: '{count} card', other: '{count} cards' },
  'board.noColumns.title': 'This board has no columns',
  'board.noColumns.body': 'Add a column to start placing cards.',
  'notFound.title': 'Page not found',
  'notFound.body': 'The page you are looking for does not exist or was moved.',
  'forbidden.title': 'No access to this board',
  'forbidden.body': 'You are not a member of this board. Ask its owner to add you.',
} satisfies Record<string, Message>;

export type MessageKey = keyof typeof en;
