// ALL facts of the Privacy policy about data. When the code saves, sends, encrypts or deletes something else, change this
// file and LEGAL_UPDATED (packages/shared/src/legal/legal.ts) in the same commit. Say only what the code does.
//
// Checked against: apps/api/src/models, services/account/userData.ts, services/instamart, and the stores of both apps.

export interface DataFact {
  data: string;
  why: string;
}

export const DATA_WE_SAVE: readonly DataFact[] = [
  {
    data: 'Your login: the account number Google gives us, or your phone number if you log in by phone',
    why: 'To know it is you. Google also sends your name and email when you log in. We do not save them.',
  },
  { data: 'Your age, gender, height, weight, weight log, goal and activity, and your name if you add it', why: 'To calculate your daily targets.' },
  { data: 'Your diet, allergies, foods you avoid or want, region, budget and number of people', why: 'To choose dishes and amounts for you.' },
  {
    data: 'Your health check: only one yes or no',
    why: 'To show a doctor message instead of a plan when a plan is not right for you. We never ask or save which condition it is.',
  },
  { data: 'Your consent and its date', why: 'To show that you agreed.' },
  { data: 'Your targets, meal plans, meal history, dish ratings, grocery lists and food at home', why: 'To run the app for you.' },
  { data: 'Dishes you make yourself: the name, meals, ingredients with amounts, and your answers about masala', why: 'To show them to you and use them in your plan. Other users cannot see them.' },
  {
    data: 'If you connect Swiggy: your Swiggy login, the ID of the address you pick, your cart, and the number, amount, payment type and payment reference of an order',
    why: 'To fill your cart and show your order. We do not save the text of your address, your card details or your UPI PIN.',
  },
  { data: 'Server logs: your IP address, the type of browser or phone, and the page or action asked for', why: 'To keep the service running and to find problems.' },
];

export interface Receiver {
  who: string;
  what: string;
}

export const WHO_GETS_DATA: readonly Receiver[] = [
  {
    who: 'Google',
    what: 'When you log in with Google, Google knows that you use Eat2Goal. Our web pages load their font from Google, and the login and delete pages load the Google button, so Google sees your IP address.',
  },
  { who: 'The company that hosts our database', what: 'It stores all the data we save about you, and the backups.' },
  { who: 'The company that hosts our server', what: 'All data passes through the server. Its logs hold your IP address.' },
  { who: 'Swiggy, only if you connect it', what: 'It gets the product names we search for, your cart, the address you pick and how you want to pay.' },
  {
    who: 'Blinkit, Zepto or BigBasket, only when you tap their link',
    what: 'The shop gets the name of that one item. Like any site you open, it also sees your IP address.',
  },
];

export const NOT_SHARED = 'We do not use advertising, analytics or AI services.';

/** The encrypted fields are SEALED_FIELDS in apps/api/src/services/profile/profileStore.ts, and `builtWith` of a plan. */
export const PROTECTION: readonly string[] = [
  'Your saved Swiggy login is encrypted before it goes into our database.',
  'These answers are encrypted in our database too: your name, age, gender, height, weight, weight log, goal, activity, workout days, daily targets, diet, allergies, the foods you dislike, avoid or want, and the health check. The target numbers we save with a plan, and its notes about foods you want, are also encrypted.',
  'The key is not in the database. Our server has it, because it needs your answers to make your plan.',
  'Not encrypted this way: your login number, region, food style, budget, number of people, treat meals, pinned meals, consent, meal plans with their dishes and daily totals, the dishes you make yourself, meal history, dish ratings, grocery lists, food at home, and your Swiggy cart and order details. People who run our database could read these. They can give a hint about your calories, diet or allergies.',
];

export const HOW_LONG: readonly string[] = [
  'Your account, answers and plans: until you delete your account. A draft plan can be replaced earlier by a new one.',
  'A dish you make yourself: until you delete it or your account. If a saved plan has the dish, we keep the version in that plan until you delete your account.',
  'A login: 7 days after you last used it. A login code for a phone number: 5 minutes.',
  'A Swiggy cart check: 30 minutes. Swiggy order details: 30 days. Your Swiggy login: until you disconnect it or it ends.',
  'Server logs and backups: they are removed later, on the schedule of the companies that host them. So deleted data can stay in a backup for some time.',
  'On the web, your goal and unfinished answers are also kept in your browser, so you can go on later. They stay there until you clear the data of this site, also after you delete your account.',
];
