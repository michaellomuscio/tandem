// Load before the CLI imports paths.js. The daemon inherits the profile on spawn.
export const args = process.argv.slice(2);
if (args[0] === '--openai') {
  args.shift();
  process.env.TANDEM_OPENAI = '1';
}
