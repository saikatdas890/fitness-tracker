/* Every sheet the app can open. Each loads on first use, and all are fetched quietly once the app is idle.
   Each opener returns a promise with whatever the sheet passes to close(), or undefined when it was dismissed. */
import { openSheet } from '../sheet.js';
import { toast } from '../notify.js';
import { openCamera, openLens } from '../lens.js';
import { touched } from '../util.js';
const files = {
  add: () => import('./add.js'), meal: () => import('./meal.js'), food: () => import('./food.js'), quick: () => import('./quick.js'),
  photo: () => import('./photo.js'), reading: () => import('./reading.js'),
  myfood: () => import('./myfood.js'), recipe: () => import('./recipe.js'), scan: () => import('./scan.js'),
  body: () => import('./body.js'), calendar: () => import('./calendar.js'), settings: () => import('./settings.js'), data: () => import('./data.js'), welcome: () => import('./welcome.js'),
  nutrient: () => import('./nutrient.js'), record: () => import('./record.js'), run: () => import('./run.js'), moves: () => import('./moves.js'), pulse: () => import('./pulse.js'), moveset: () => import('./moveset.js'), routes: () => import('./routes.js')
};
const open = (file, name) => async props => {
  let part; try { part = await files[file](); } catch (e) { console.error(e); toast('That part of the app could not be loaded. Check your connection.', 'Retry', () => open(file, name)(props)); return; }
  return openSheet(part[name], props);
};

/* A camera is asked for here and now, because only a tap may do that, see lens.js. It is off when the sheet has closed, whatever happened in between */
const withCamera = (sheet, turnOn) => (props = {}) => { if (!touched()) return sheet(props); const camera = turnOn(); return sheet({ ...props, camera }).finally(() => camera.then(c => c.stop(), () => {})); };

export const openAdd = open('add', 'AddSheet');              // { slot?, d?, way?: 'photo' | 'text' | 'scan' | 'quick' }   the main way to log
export const openPick = open('add', 'PickSheet');            // { title? }                 -> a meal item with its amount
export const openMeal = open('meal', 'MealSheet');           // { meal }                   a saved meal (has id) or a new one to check and save
export const openFood = open('food', 'FoodSheet');           // { food, slot?, d?, pick? } logs the food, or -> the item when pick is true
export const openQuick = open('quick', 'QuickSheet');        // { slot?, d? }              -> an item typed in as calories
export const openPhoto = open('photo', 'PhotoSheet');        // { files?, way?: 'text' }   -> { items, name, thumb, note }
export const openReader = open('reading', 'ReaderSheet');    // {}                         choose who reads photos -> true once it is ready to use
export const openMyFood = open('myfood', 'MyFoodSheet');     // { food?, bar?, name? }     -> the saved food
export const openRecipe = open('recipe', 'RecipeSheet');     // { food? }                  -> the saved recipe
export const openScan = withCamera(open('scan', 'ScanSheet'), openCamera);   // {}            -> a food
export const openWater = open('body', 'WaterSheet');         // { d }
export const openWeight = open('body', 'WeightSheet');       // { d }
export const openCalendar = open('calendar', 'CalendarSheet');
export const openSettings = open('settings', 'SettingsSheet');
export const openData = open('data', 'DataSheet');           // back up, restore, export, delete
export const openWelcome = open('welcome', 'WelcomeSheet');  // { upgrade: true for people who used the earlier version }
export const openNutrient = open('nutrient', 'NutrientSheet'); // { k, days: [dates] }
export const openNutrients = open('nutrient', 'NutrientsSheet'); // { by?: 'week' }     all of them, lowest first
export const openRecord = open('record', 'RecordSheet');     // { kind?: 'run' | 'walk' }  get ready and record, or back to a recording
export const openRun = open('run', 'RunSheet');              // { run, fresh? }
export const openMap = open('run', 'MapSheet');              // { run, rows }
export const openEditRun = open('run', 'EditRunSheet');      // { run? }                   change one, or add one by hand -> the saved run
export const openHistory = open('moves', 'HistorySheet');
export const pickFiles = () => files.moves().then(m => m.pick());   // activity files from other apps
const pulse = open('pulse', 'PulseSheet');
export const openPulse = (props = {}) => props.measure ? withCamera(pulse, openLens)(props) : pulse(props);   // { measure?, how?: 'rest' | 'after' }
export const openMoveSettings = open('moveset', 'MoveSettingsSheet');
export const openRoutes = open('routes', 'RoutesSheet');       // { kind?, pick? }  routes near you  -> the one to follow, when pick is true
export const openWay = open('routes', 'WaySheet');             // { route } or { link: text }  one route on the map  -> it, once it is to be followed
export const warmUp = () => Promise.allSettled(Object.values(files).map(f => f()));
