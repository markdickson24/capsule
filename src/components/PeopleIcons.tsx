import { icon } from './home/HomeIcons';

// Path data from the Alerts and Profiles Figma file (p06WKb2aVRcRLFMLGef5ym), 24pt grid.
// The heavier strokes are Figma's: those glyphs are only drawn at badge size.
const CIRCLE = 'M21 12C21 16.97 16.97 21 12 21C7.03 21 3 16.97 3 12C3 7.03 7.03 3 12 3C16.97 3 21 7.03 21 12Z';

export const LockOpen = icon(24, 2, [
  'M5 11H19C20.1 11 21 11.9 21 13V20C21 21.1 20.1 22 19 22H5C3.9 22 3 21.1 3 20V13C3 11.9 3.9 11 5 11Z',
  'M7 11V7C7 4.2 9.2 2 12 2C14.4 2 16.4 3.7 16.9 6',
]);
export const Clock = icon(24, 2.67, [
  'M22 12C22 17.52 17.52 22 12 22C6.48 22 2 17.52 2 12C2 6.48 6.48 2 12 2C17.52 2 22 6.48 22 12Z',
  'M12 6V12L16 14',
]);
export const Heart = icon(24, 2.4, [
  'M19 14C20.49 12.54 22 10.79 22 8.5C22 7.04 21.42 5.64 20.39 4.61C19.36 3.58 17.96 3 16.5 3C14.74 3 13.5 3.5 12 5C10.5 3.5 9.26 3 7.5 3C6.04 3 4.64 3.58 3.61 4.61C2.58 5.64 2 7.04 2 8.5C2 10.8 3.5 12.54 5 14L12 21L19 14Z',
]);
export const Calendar = icon(24, 2.4, [
  'M5 4H19C20.1 4 21 4.9 21 6V20C21 21.1 20.1 22 19 22H5C3.9 22 3 21.1 3 20V6C3 4.9 3.9 4 5 4Z',
  'M16 2V6M8 2V6M3 10H21',
]);
export const Bell = icon(24, 2, [
  'M18 8C18 6.41 17.37 4.88 16.24 3.76C15.12 2.63 13.59 2 12 2C10.41 2 8.88 2.63 7.76 3.76C6.63 4.88 6 6.41 6 8C6 15 3 17 3 17H21C21 17 18 15 18 8Z',
  'M13.73 21C13.37 21.62 12.71 22 12 22C11.29 22 10.63 21.62 10.27 21',
]);
export const AlertCircle = icon(24, 2, [CIRCLE, 'M12 8V12.5M12 16V16.01']);
export const UserMinus = icon(24, 2, [
  'M13 8C13 10.21 11.21 12 9 12C6.79 12 5 10.21 5 8C5 5.79 6.79 4 9 4C11.21 4 13 5.79 13 8Z',
  'M2.5 21C2.5 17.4 5.4 15 9 15C12.6 15 15.5 17.4 15.5 21',
  'M16 11H22',
]);
export const Flag = icon(24, 2, ['M5 21V4H17L15 8L17 12H5']);
export const Ban = icon(24, 2, [CIRCLE, 'M5.7 5.7L18.3 18.3']);
export const ChevronDown = icon(24, 2, ['M6 9L12 15L18 9']);
export const Play = icon(24, 2, ['M8 5L19 12L8 19Z']);
