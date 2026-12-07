import chalk from 'chalk';

export const theme = {
  primary: chalk.hex('#E0E0E0'),
  success: chalk.hex('#00FF66'),
  warning: chalk.hex('#FFD700'),
  error: chalk.hex('#FF3333'),
  secondary: chalk.hex('#777777'),
  accent: chalk.hex('#00FF66').bold,

  logSuccess: (msg) => console.log(`${chalk.hex('#00FF66')('[SUCCESS]')} ${chalk.hex('#E0E0E0')(msg)}`),
  logInfo: (msg) => console.log(`${chalk.hex('#777777')('[INFO]')} ${chalk.hex('#E0E0E0')(msg)}`),
  logWarning: (msg) => console.log(`${chalk.hex('#FFD700')('[WARNING]')} ${chalk.hex('#FFD700')(msg)}`),
  logError: (msg) => console.log(`${chalk.hex('#FF3333')('[ERROR]')} ${chalk.hex('#FF3333')(msg)}`),
  logSystem: (msg) => console.log(`${chalk.hex('#00FF66')('[SYSTEM]')} ${chalk.hex('#E0E0E0')(msg)}`),
};
