import {
  ChatInputCommandInteraction,
  Client,
  Events,
  GatewayIntentBits,
  type Message,
  MessageFlags,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "./config.ts";
import { askAboutGame, knowledgeSummary, syncKnowledge } from "./claude.ts";

const COOLDOWN_MS = 10_000; // per user, to keep API spend in check
const lastAsked = new Map<string, number>();

const commands = [
  new SlashCommandBuilder()
    .setName("ask")
    .setDescription("Ask a question about the game")
    .addStringOption((o) =>
      o.setName("question").setDescription("What do you want to know?").setRequired(true).setMaxLength(1000),
    ),
  new SlashCommandBuilder()
    .setName("reload")
    .setDescription("Re-read the game's GitHub repo now")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
].map((c) => c.toJSON());

async function registerCommands() {
  const rest = new REST().setToken(config.discordToken);
  const route = config.discordGuildId
    ? Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId)
    : Routes.applicationCommands(config.discordClientId);
  await rest.put(route, { body: commands });
  console.log(`Registered slash commands ${config.discordGuildId ? "in guild " + config.discordGuildId : "globally"}.`);
}

/** Discord caps messages at 2000 chars; split on line breaks where possible. */
function chunk(text: string, size = 1900): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > size) {
    let cut = rest.lastIndexOf("\n", size);
    if (cut < size / 2) cut = size;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

function onCooldown(userId: string): boolean {
  const now = Date.now();
  if (now - (lastAsked.get(userId) ?? 0) < COOLDOWN_MS) return true;
  lastAsked.set(userId, now);
  return false;
}

async function answer(question: string, asker: string): Promise<string> {
  try {
    return await askAboutGame(question, asker);
  } catch (err) {
    console.error("Failed to answer:", err);
    return "Something went wrong while I was looking that up. Please try again in a bit.";
  }
}

async function handleAsk(interaction: ChatInputCommandInteraction) {
  if (onCooldown(interaction.user.id)) {
    await interaction.reply({ content: "Slow down a little — try again in a few seconds.", flags: MessageFlags.Ephemeral });
    return;
  }
  const question = interaction.options.getString("question", true);
  await interaction.deferReply(); // answers can take a while
  const reply = await answer(question, interaction.user.displayName);
  const [first, ...more] = chunk(`> ${question}\n\n${reply}`);
  await interaction.editReply(first);
  for (const part of more) await interaction.followUp(part);
}

async function handleReload(interaction: ChatInputCommandInteraction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await syncKnowledge(true);
    await interaction.editReply(`Reloaded: ${knowledgeSummary()}.`);
  } catch (err) {
    console.error("Reload failed:", err);
    await interaction.editReply("Reload failed; check the bot's logs.");
  }
}

async function handleMention(message: Message, botId: string) {
  const question = message.content.replace(new RegExp(`<@!?${botId}>`, "g"), "").trim();
  if (!question) {
    await message.reply("Ask me anything about the game! For example: `@me how does crafting work?`");
    return;
  }
  if (onCooldown(message.author.id)) {
    await message.react("⏳");
    return;
  }
  if ("sendTyping" in message.channel) await message.channel.sendTyping();
  const reply = await answer(question, message.member?.displayName ?? message.author.displayName);
  const [first, ...more] = chunk(reply);
  await message.reply(first);
  for (const part of more) await message.reply(part);
}

const client = new Client({
  // Discord delivers message text for messages that @mention the bot, so the
  // privileged Message Content intent is not needed.
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
});

client.once(Events.ClientReady, (c) => console.log(`Logged in as ${c.user.tag}.`));

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName === "ask") await handleAsk(interaction);
  else if (interaction.commandName === "reload") await handleReload(interaction);
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !client.user) return;
  if (!message.mentions.users.has(client.user.id)) return;
  try {
    await handleMention(message, client.user.id);
  } catch (err) {
    console.error("Mention handler failed:", err);
  }
});

console.log("Reading the game's repo from GitHub...");
await syncKnowledge(true);
await registerCommands();
await client.login(config.discordToken);

if (config.refreshMinutes > 0) {
  setInterval(() => {
    syncKnowledge().catch((err) => console.error("Repo refresh failed:", err));
  }, config.refreshMinutes * 60_000);
}
