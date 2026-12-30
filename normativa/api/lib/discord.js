const { URLSearchParams } = require("node:url");

function missingOAuthConfig(stage = "start") {
  const required = ["SESSION_SECRET", "DISCORD_CLIENT_ID"];
  if (stage === "callback") {
    required.push("DISCORD_CLIENT_SECRET");
  }
  const isLocal = process.env.NODE_ENV !== "production";
  if (stage === "callback" && !(process.env.POSTGRES_URL || process.env.DATABASE_URL)) {
    required.push("POSTGRES_URL");
  } else if (!isLocal && !(process.env.POSTGRES_URL || process.env.DATABASE_URL)) {
    required.push("POSTGRES_URL");
  }
  return required.filter((key) => !process.env[key]?.trim());
}

function discordAuthorizeUrl(baseUrl, state) {
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: process.env.DISCORD_REDIRECT_URI || `${baseUrl}/api/auth/discord/callback`,
    response_type: "code",
    scope: "identify",
    state
  });
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

async function exchangeCode(code, baseUrl) {
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    client_secret: process.env.DISCORD_CLIENT_SECRET,
    grant_type: "authorization_code",
    code,
    redirect_uri: process.env.DISCORD_REDIRECT_URI || `${baseUrl}/api/auth/discord/callback`
  });
  const response = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params
  });
  if (!response.ok) {
    throw new Error("Discord rechazó el intercambio OAuth.");
  }
  return response.json();
}

async function getDiscordUser(accessToken) {
  const response = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok) {
    throw new Error("No se pudo obtener el usuario de Discord.");
  }
  return response.json();
}

function discordBotConfig() {
  const missing = ["DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID"].filter((key) => !process.env[key]?.trim());
  if (missing.length) throw new Error(`Falta configurar ${missing.join(" y ")}.`);
  return { token: process.env.DISCORD_BOT_TOKEN, guildId: process.env.DISCORD_GUILD_ID };
}

async function discordBotRequest(path, options = {}) {
  const { token } = discordBotConfig();
  const response = await fetch(`https://discord.com/api/v10${path}`, {
    ...options,
    headers: {
      Authorization: `Bot ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  if (!response.ok && response.status !== 404) {
    const error = new Error(`Discord respondió ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  if (response.status === 404) return null;
  if (response.status === 204) return {};
  return response.json();
}

async function getGuildMember(discordId) {
  const { guildId } = discordBotConfig();
  return discordBotRequest(`/guilds/${guildId}/members/${discordId}`);
}

async function setGuildRole(discordId, roleId, shouldHave) {
  const { guildId } = discordBotConfig();
  return discordBotRequest(`/guilds/${guildId}/members/${discordId}/roles/${roleId}`, {
    method: shouldHave ? "PUT" : "DELETE",
    body: shouldHave ? "{}" : undefined
  });
}

module.exports = {
  discordAuthorizeUrl,
  exchangeCode,
  getDiscordUser,
  getGuildMember,
  setGuildRole,
  missingOAuthConfig
};
