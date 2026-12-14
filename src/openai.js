// Local stdio entry for ChatGPT Desktop and Codex. Set the profile before loading
// paths.js (including via client.js). Never inherit a Claude job or its session.
process.env.TANDEM_OPENAI = '1';
delete process.env.TANDEM_ROUTINE;
delete process.env.TANDEM_SESSION_ID;
delete process.env.TANDEM_SESSION;
await import('./mcp.js');
