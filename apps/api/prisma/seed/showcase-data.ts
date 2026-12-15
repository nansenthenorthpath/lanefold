export interface ShowCard {
  key: string;
  column: string;
  title: string;
  description?: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  due?: number;
  assignee?: number;
  author: number;
  labels: string[];
  custom?: Record<string, unknown>;
  ageDays: number;
  path?: string[];
  checklist?: [string, boolean][];
  comments?: [number, string, number][];
  blockedBy?: string[];
  archived?: boolean;
}

export interface ShowBoard {
  boardName: string;
  cards: ShowCard[];
  rules: { name: string; trigger: Record<string, unknown>; conditions?: Record<string, unknown>[]; actions: Record<string, unknown>[] }[];
}

export const ROADMAP: ShowBoard = {
  boardName: 'Product roadmap',
  cards: [
    {
      key: 'RM-1', column: 'In progress', title: 'Командні простори: окремі права для гостей і підрядників',
      description: 'Зараз гість бачить усі дошки робочого простору. Потрібна окрема роль із доступом лише до вибраних дошок і без експорту.\n\nМакети погоджені, лишається міграція існуючих запрошень.',
      priority: 'HIGH', due: 6, assignee: 3, author: 0, labels: ['feature', 'backend', 'security'], custom: { story_points: 8, team: 'Platform' }, ageDays: 21,
      path: ['Backlog', 'To do', 'In progress'],
      checklist: [['Описати модель ролей у RFC', true], ['Міграція запрошень без втрати доступу', true], ['Перевірка прав на експорт і API', false], ['Оновити сторінку «Учасники»', false]],
      comments: [[0, 'Гостям не потрібен експорт — давайте заборонимо його на рівні політики, а не інтерфейсу. {3}, це вкладається в цей спринт?', 52], [3, 'Так, політика вже окремий модуль. Тестові випадки додам до кінця тижня.', 50], [7, 'Can we also hide the member list from guests? Two customers asked for it last week.', 20]],
    },
    {
      key: 'RM-2', column: 'In progress', title: 'Shared views: save a filter and send the link to a teammate',
      description: 'People rebuild the same filter every Monday. Saved views should keep the query, grouping and column visibility, and open from a short link.',
      priority: 'MEDIUM', due: 12, assignee: 7, author: 0, labels: ['feature', 'frontend'], custom: { story_points: 5, team: 'Growth' }, ageDays: 14, path: ['Backlog', 'In progress'],
      checklist: [['Save query and grouping', true], ['Short link route', false], ['Empty state for deleted views', false]],
    },
    {
      key: 'RM-3', column: 'Review', title: 'Прискорити відкриття дошки з 50 000 карток',
      description: 'Холодне відкриття займає 2,4 с на повільному ноутбуці. Профіль показує, що більшість часу — у підрахунку фасетів.',
      priority: 'URGENT', due: -2, assignee: 5, author: 0, labels: ['performance', 'backend'], custom: { story_points: 5, team: 'Platform' }, ageDays: 30, path: ['To do', 'In progress', 'Review'],
      comments: [[5, 'Покриваючий індекс дав 3× на фасетах. Лишилось прибрати подвійний прохід по прикріплених мітках.', 70], [0, 'Дякую, {5}. Додайте у PR заміри до і після — вони потрібні для нотаток до релізу.', 30]],
    },
    {
      key: 'RM-4', column: 'To do', title: 'Webhook-и для зовнішніх систем',
      description: '', priority: 'MEDIUM', due: 28, assignee: 8, author: 0, labels: ['feature', 'backend'], custom: { story_points: 13, team: 'Platform' }, ageDays: 9, path: ['Backlog', 'To do'],
      blockedBy: ['RM-1'],
    },
    {
      key: 'RM-5', column: 'To do', title: 'Rework the empty board so a new team can start in under a minute',
      description: 'Offer three starting templates and explain what a WIP limit is in one sentence.', priority: 'HIGH', due: 3, assignee: 2, author: 0, labels: ['design', 'improvement'], custom: { story_points: 3, team: 'Growth' }, ageDays: 6,
      comments: [[2, 'Тексти для шаблонів готові у Notion, перенесу сюди до четверга.', 8]],
    },
    {
      key: 'RM-6', column: 'Backlog', title: 'Темна тема для листів-дайджестів',
      description: 'Частина клієнтів читає пошту в темному режимі, і наші сині посилання майже не видно.', priority: 'LOW', assignee: 6, author: 4, labels: ['design', 'quick-win'], custom: { story_points: 2, team: 'Growth' }, ageDays: 40,
    },
    {
      key: 'RM-7', column: 'Backlog', title: 'Audit log export for compliance reviews',
      description: 'Finance asked for a yearly export of who changed what. CSV is enough for now; signed PDF can wait.', priority: 'MEDIUM', due: 45, author: 0, labels: ['feature', 'security'], custom: { story_points: 8, team: 'Data' }, ageDays: 33,
    },
    {
      key: 'RM-8', column: 'Backlog', title: 'Імпорт із Trello JSON', description: 'Три потенційні клієнти питали про міграцію. Достатньо карток, колонок, міток і чекліст.', priority: 'MEDIUM', author: 4, assignee: 1, labels: ['feature', 'research'], custom: { story_points: 5, team: 'Data' }, ageDays: 18,
    },
    {
      key: 'RM-9', column: 'Backlog', title: 'Автозбереження чернетки коментаря, якщо вкладку закрито випадково', priority: 'LOW', author: 6, labels: ['improvement', 'frontend'], custom: { story_points: 2, team: 'Growth' }, ageDays: 11,
    },
    {
      key: 'RM-10', column: 'Done', title: 'Сповіщення про згадки зі згортанням за хвилину',
      description: 'Випущено в 1.4. Якщо людину згадали п’ять разів за хвилину, вона бачить одне сповіщення з лічильником.', priority: 'HIGH', assignee: 3, author: 0, labels: ['feature', 'backend'], custom: { story_points: 5, team: 'Platform', release_date: '2026-11-18' }, ageDays: 55, path: ['To do', 'In progress', 'Review', 'Done'],
    },
    {
      key: 'RM-11', column: 'Done', title: 'Fix the double scrollbar in the card panel on Windows', priority: 'LOW', assignee: 7, author: 8, labels: ['bug', 'frontend', 'quick-win'], custom: { story_points: 1, team: 'Growth' }, ageDays: 48, path: ['To do', 'In progress', 'Done'],
    },
    {
      key: 'RM-12', column: 'Backlog', title: 'Старі картки без руху понад 90 днів: пропонувати архівацію',
      description: 'Не архівувати автоматично — лише показувати підказку власнику дошки.', priority: 'LOW', author: 0, labels: ['improvement'], custom: { story_points: 3, team: 'Data' }, ageDays: 70, archived: true,
    },
  ],
  rules: [
    { name: 'Нова термінова картка — власнику дошки', trigger: { type: 'card.created' }, conditions: [{ field: 'priority', op: 'is', value: 'URGENT' }], actions: [{ type: 'comment', body: 'Термінову картку створено. Власник дошки отримав листа.' }, { type: 'email', to: 'owner', subject: 'Нова термінова картка', body: 'На дошці з’явилась термінова картка. Перегляньте її сьогодні.' }] },
    { name: 'Done: close the checklist', trigger: { type: 'card.moved' }, actions: [{ type: 'checkAllChecklist' }] },
  ],
};

export const MOBILE: ShowBoard = {
  boardName: 'Mobile release',
  cards: [
    {
      key: 'MR-1', column: 'Release candidate', title: 'Подати збірку 5.2 до App Store Review',
      description: 'Збірка 5.2.0 (418) пройшла регресію на iOS 17 і 18. Потрібні нові знімки екрана для iPad та оновлені нотатки про версію.',
      priority: 'URGENT', due: 1, assignee: 1, author: 1, labels: ['store', 'ios'], ageDays: 12, path: ['Backlog', 'In development', 'QA', 'Release candidate'],
      checklist: [['Збірка підписана релізним сертифікатом', true], ['Знімки екрана для iPad Pro', true], ['Нотатки про версію українською та англійською', false], ['Відповіді на питання рев’ювера щодо сповіщень', false]],
      comments: [[1, '{2}, потрібне фінальне слово по нотатках до обіду, інакше пропустимо вікно ревʼю.', 5], [2, 'Нотатки готові, залишилось скоротити до 4000 символів. Надішлю через годину.', 4]],
      blockedBy: ['MR-3'],
    },
    {
      key: 'MR-2', column: 'In development', title: 'Push notifications arrive twice on Android 14 when the app is in the background',
      description: 'Reproduced on Pixel 8 and Galaxy S23. Looks like the notification channel is registered both by the SDK and by our own code after the 5.1 update.',
      priority: 'HIGH', due: 4, assignee: 7, author: 2, labels: ['bug', 'android'], ageDays: 9, path: ['Backlog', 'In development'],
      checklist: [['Reproduce with a clean install', true], ['Remove the duplicate channel registration', false], ['Add a regression test for the channel list', false]],
      comments: [[7, 'Found it: the channel id differs by a trailing underscore, so Android treats them as two channels. Fix is one line, test is the real work.', 3]],
    },
    {
      key: 'MR-3', column: 'QA', title: 'Оплата Apple Pay зависає на екрані підтвердження',
      description: 'Після 3D Secure кнопка «Підтвердити» лишається неактивною приблизно в одному випадку з двадцяти. Логи показують, що колбек приходить до того, як екран готовий його прийняти.',
      priority: 'URGENT', due: 0, assignee: 0, author: 2, labels: ['bug', 'ios'], ageDays: 16, path: ['Backlog', 'In development', 'QA'],
      checklist: [['Відтворити на пристрої з iOS 17.6', true], ['Виправити гонку між колбеком і екраном', true], ['Прогнати 200 платежів у пісочниці', false]],
      comments: [[0, 'Виправлення в збірці 418. {1}, чи можна ще раз пройти сценарій на реальному пристрої?', 26], [1, 'Пройшов 40 разів поспіль — без зависань. Лишилась пісочниця.', 22]],
    },
    {
      key: 'MR-4', column: 'In development', title: 'Offline mode for the task list',
      description: 'Show the last synced list with a clear offline banner, queue edits locally and replay them in order when the connection returns.',
      priority: 'HIGH', due: 14, assignee: 7, author: 1, labels: ['feature', 'improvement'], ageDays: 25, path: ['Backlog', 'In development'],
      checklist: [['Local store schema', true], ['Edit queue with ordering', true], ['Conflict message when the server version changed', false], ['Offline banner and retry', false], ['Manual test on a train', false]],
    },
    {
      key: 'MR-5', column: 'Backlog', title: 'Віджет «Сьогодні» на домашньому екрані', description: 'Три найближчі дедлайни. Лише читання, без дій.', priority: 'MEDIUM', due: 40, assignee: 0, author: 1, labels: ['feature', 'design'], ageDays: 20,
    },
    {
      key: 'MR-6', column: 'Backlog', title: 'Reduce cold start time below 1.5 seconds on mid-range phones', priority: 'MEDIUM', author: 1, labels: ['improvement', 'tech-debt'], ageDays: 34,
      description: 'Current median is 2.3 s on a Redmi Note 11. Most of it is eager module loading and a blocking font read.',
    },
    {
      key: 'MR-7', column: 'Backlog', title: 'Темна тема: контраст підписів у календарі', priority: 'LOW', author: 2, assignee: 2, labels: ['design', 'bug'], ageDays: 7, description: '',
    },
    {
      key: 'MR-8', column: 'QA', title: 'Tablet layout: two-pane view clips the card title at 820 px', priority: 'MEDIUM', due: -3, assignee: 2, author: 7, labels: ['bug', 'design', 'ios'], ageDays: 14, path: ['Backlog', 'In development', 'QA'],
      comments: [[2, 'Не відтворюється на iPad 10, лише на mini у вузькому розкладі. Додам знімки до картки.', 40]],
    },
    {
      key: 'MR-9', column: 'Shipped', title: 'Біометричний вхід замість PIN', priority: 'HIGH', assignee: 0, author: 1, labels: ['feature', 'ios', 'android'], ageDays: 60, path: ['Backlog', 'In development', 'QA', 'Release candidate', 'Shipped'],
      description: 'Випущено в 5.1. Якщо біометрія недоступна, лишається PIN.',
    },
    {
      key: 'MR-10', column: 'Shipped', title: 'Fix crash when opening a card from a deleted board link', priority: 'URGENT', assignee: 7, author: 2, labels: ['bug', 'android'], ageDays: 41, path: ['In development', 'QA', 'Shipped'],
    },
    {
      key: 'MR-11', column: 'Backlog', title: 'Update store screenshots and the short description for the spring campaign', priority: 'LOW', due: 20, author: 1, assignee: 2, labels: ['store', 'design'], ageDays: 5,
    },
  ],
  rules: [
    { name: 'Блокери релізу', trigger: { type: 'card.moved' }, conditions: [{ field: 'priority', op: 'is', value: 'URGENT' }], actions: [{ type: 'comment', body: 'Термінова картка змінила стан. Перевірте, чи не блокує вона релізну збірку.' }] },
  ],
};

export const SUPPORT: ShowBoard = {
  boardName: 'Support triage',
  cards: [
    {
      key: 'SP-1', column: 'Investigating', title: 'Клієнт не отримує листи для скидання пароля (домен на Microsoft 365)',
      description: 'Три звернення за тиждень з одного домену. Листи не потрапляють навіть у спам. У журналі пошти статус «delivered», тож схоже на фільтр на їхньому боці.',
      priority: 'HIGH', due: 1, assignee: 3, author: 2, labels: ['bug', 'customer'], ageDays: 6, path: ['New', 'Investigating'],
      checklist: [['Перевірити SPF і DKIM нашого домену', true], ['Попросити клієнта додати відправника в безпечний список', false], ['Відповісти клієнту з інструкцією', false]],
      comments: [[3, 'SPF і DKIM у нормі. Попросив їхнього адміністратора перевірити журнал карантину.', 30], [2, '{3}, якщо до п’ятниці не з’ясується, пропоную тимчасово дати їм вхід за одноразовим кодом.', 24]],
    },
    {
      key: 'SP-2', column: 'New', title: 'Refund request: annual plan charged after cancellation', priority: 'URGENT', due: 0, author: 9, assignee: 8, labels: ['billing', 'customer'], ageDays: 1,
      description: 'Customer cancelled on 2 December and was charged on the 9th. Invoice attached to the ticket. Policy allows a full refund within 14 days.',
      comments: [[8, 'Checked the billing log: the cancellation was recorded after the renewal job had already started. Refund approved, sending the confirmation now.', 2]],
    },
    {
      key: 'SP-3', column: 'New', title: 'Не відкривається посилання на дошку з гостьовим доступом', priority: 'MEDIUM', author: 9, labels: ['account', 'bug'], ageDays: 0, description: '',
    },
    {
      key: 'SP-4', column: 'Waiting for customer', title: 'Import from CSV stops at row 1,204', priority: 'MEDIUM', due: -4, assignee: 8, author: 2, labels: ['customer', 'bug'], ageDays: 12, path: ['New', 'Investigating', 'Waiting for customer'],
      description: 'The file uses semicolons and has a stray quote in row 1,204. We asked for the original file twice.',
      comments: [[8, 'Sent the second reminder with a link to the error report download. Will close it on Friday if there is still no answer.', 100]],
    },
    {
      key: 'SP-5', column: 'Waiting for customer', title: 'Запит на інтеграцію з Jira Cloud', priority: 'LOW', assignee: 0, author: 2, labels: ['feature-request', 'customer'], ageDays: 20, path: ['New', 'Waiting for customer'],
      description: 'Уточнюємо, чи потрібна двостороння синхронізація статусів, чи достатньо посилання на задачу.',
    },
    {
      key: 'SP-6', column: 'Investigating', title: 'Slow board for one workspace with 30 000 archived cards', priority: 'HIGH', due: 5, assignee: 3, author: 8, labels: ['bug', 'customer'], ageDays: 8, path: ['New', 'Investigating'],
      checklist: [['Collect a profile from the customer account', true], ['Check the archived filter plan', false]],
    },
    {
      key: 'SP-7', column: 'Resolved', title: 'Користувач не може змінити мову інтерфейсу', priority: 'LOW', assignee: 0, author: 9, labels: ['account'], ageDays: 25, path: ['New', 'Investigating', 'Resolved'],
      description: 'Мова зберігалась лише в браузері. Виправлено в 1.6 — тепер вона прив’язана до профілю.',
    },
    {
      key: 'SP-8', column: 'Resolved', title: 'Duplicate invoices for the Team plan in November', priority: 'HIGH', assignee: 8, author: 2, labels: ['billing', 'customer'], ageDays: 37, path: ['New', 'Investigating', 'Resolved'],
    },
    {
      key: 'SP-9', column: 'New', title: 'Як перенести картки між двома робочими просторами?', priority: 'LOW', author: 9, labels: ['feature-request'], ageDays: 2, description: 'Питання від клієнта: чи є спосіб без експорту й імпорту?',
    },
  ],
  rules: [
    { name: 'Billing issues go first', trigger: { type: 'card.created' }, actions: [{ type: 'priority', priority: 'HIGH' }] },
  ],
};
