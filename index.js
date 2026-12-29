require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionsBitField,
  MessageFlags,
  Events,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  SlashCommandBuilder,
  REST,
  Routes,
} = require('discord.js');

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATA_FILE = path.join(__dirname, 'polls.json');

const EMOJI_CONFIG = {
  toai_mong: {
    name: '1toaimong',
    id: '1583095052899590255',
    fallback: '🗡️',
  },
  thiet_y: {
    name: '2thiety',
    id: '1583095066275225600',
    fallback: '🛡️',
  },
  huyet_ha: {
    name: '3huyetha',
    id: '1583095077323145326',
    fallback: '🔥',
  },
  than_tuong: {
    name: '4thantuong',
    id: '1583095091629924522',
    fallback: '🎶',
  },
  to_van: {
    name: '5tovan',
    id: '1583095109937926254',
    fallback: '🌸',
  },
  cuu_linh: {
    name: '6cuulinh',
    id: '1583095128006983802',
    fallback: '🪻',
  },
  long_ngam: {
    name: '7longngam',
    id: '1583095138887012352',
    fallback: '🐉',
  },
  huyen_co: {
    name: '8huyenco',
    id: '1583095151100821635',
    fallback: '⚙️',
  },
  khong_tham_gia: {
    name: '',
    id: '',
    fallback: '🚫',
  },
};

const OPTIONS = [
  { key: 'toai_mong', label: 'Toái Mộng', emoji: '🗡️' },
  { key: 'thiet_y', label: 'Thiết Y', emoji: '🛡️' },
  { key: 'huyet_ha', label: 'Huyết Hà', emoji: '🔥' },
  { key: 'than_tuong', label: 'Thần Tương', emoji: '🎶' },
  { key: 'to_van', label: 'Tố Vấn', emoji: '🌸' },
  { key: 'cuu_linh', label: 'Cửu Linh', emoji: '🪻' },
  { key: 'long_ngam', label: 'Long Ngâm', emoji: '🐉' },
  { key: 'huyen_co', label: 'Huyền Cơ', emoji: '⚙️' },
  { key: 'khong_tham_gia', label: 'Không tham gia', emoji: '🚫' },
];

const MINUTES_CHOICES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

const polls = new Map();
const timePickers = new Map();
const pollUpdateTimers = new Map();
const resolvedEmojiCache = new Map();
let saveTimer = null;

function resolveOptionEmoji(guild, opt) {
  const cacheKey = `${guild?.id || 'global'}:${opt.key}`;
  if (resolvedEmojiCache.has(cacheKey)) {
    return resolvedEmojiCache.get(cacheKey);
  }

  const cfg = EMOJI_CONFIG[opt.key];
  const fallbackEmoji = (cfg && cfg.fallback) || opt.emoji || '⚔️';
  let result;

  if (cfg && cfg.id) {
    const emojiName = cfg.name || opt.key;
    result = {
      id: cfg.id,
      mention: `<:${emojiName}:${cfg.id}>`,
    };
  } else if (cfg && cfg.name) {
    const custom =
      guild?.emojis.cache.find((e) => e.name === cfg.name) ||
      client.emojis.cache.find((e) => e.name === cfg.name);
    result = custom
      ? { id: custom.id, mention: custom.toString() }
      : { id: fallbackEmoji, mention: fallbackEmoji };
  } else {
    result = {
      id: fallbackEmoji,
      mention: fallbackEmoji,
    };
  }

  resolvedEmojiCache.set(cacheKey, result);
  return result;
}

function isAdmin(member) {
  if (!member) return false;
  return (
    member.permissions.has(PermissionsBitField.Flags.Administrator) ||
    member.permissions.has(PermissionsBitField.Flags.ManageGuild)
  );
}

function createEmptyBuckets() {
  const buckets = {};
  for (const opt of OPTIONS) {
    buckets[opt.key] = new Set();
  }
  return buckets;
}

function savePollsSnapshot() {
  try {
    const serialized = {};
    for (const [messageId, poll] of polls.entries()) {
      const bucketsObj = {};
      for (const opt of OPTIONS) {
        bucketsObj[opt.key] = Array.from(poll.buckets[opt.key] || []);
      }

      serialized[messageId] = {
        messageId: poll.messageId,
        channelId: poll.channelId,
        title: poll.title,
        endsAt: poll.endsAt,
        closed: poll.closed,
        buckets: bucketsObj,
        userNames: Object.fromEntries(poll.userNames || new Map()),
      };
    }

    const tempFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(serialized), 'utf8');
    fs.renameSync(tempFile, DATA_FILE);
  } catch (err) {
    console.error('Lỗi lưu snapshot polls:', err);
  }
}

function scheduleSaveSnapshot(delayMs = 3000) {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    savePollsSnapshot();
  }, delayMs);
}

function loadPollsSnapshot() {
  if (!fs.existsSync(DATA_FILE)) return;

  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const data = JSON.parse(raw);

    let restoredCount = 0;
    for (const [messageId, saved] of Object.entries(data)) {
      const buckets = createEmptyBuckets();
      for (const opt of OPTIONS) {
        const arr = saved.buckets?.[opt.key];
        if (Array.isArray(arr)) {
          buckets[opt.key] = new Set(arr);
        }
      }

      const userNames = new Map(Object.entries(saved.userNames || {}));

      const poll = {
        messageId: saved.messageId,
        channelId: saved.channelId,
        title: saved.title,
        endsAt: saved.endsAt,
        closed: Boolean(saved.closed),
        timer: null,
        buckets,
        userNames,
      };

      polls.set(messageId, poll);
      restoredCount += 1;

      if (!poll.closed) {
        scheduleClose(poll);
      }
    }

    console.log(`✅ Đã khôi phục ${restoredCount} bảng vote từ ${DATA_FILE}`);
  } catch (err) {
    console.error('Lỗi đọc snapshot polls:', err);
  }
}

function getDateChoices() {
  const nowVn = new Date(Date.now() + VN_OFFSET_MS);
  const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const list = [];

  for (let i = 0; i < 7; i++) {
    const d = new Date(nowVn.getTime() + i * 24 * 60 * 60 * 1000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const dow = dayNames[d.getUTCDay()];

    let tag = '';
    if (i === 0) tag = ' (Hôm nay)';
    else if (i === 1) tag = ' (Ngày mai)';

    list.push({
      value: `${yyyy}-${mm}-${dd}`,
      label: `${dd}/${mm}/${yyyy} - ${dow}${tag}`,
    });
  }

  return list;
}

function vnDateTimeToTimestamp(dateStr, hourStr, minuteStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const h = Number(hourStr);
  const min = Number(minuteStr);
  return Date.UTC(y, m - 1, d, h, min, 0, 0) - VN_OFFSET_MS;
}

function timestampToVnParts(ts) {
  const vnDate = new Date(ts + VN_OFFSET_MS);
  const yyyy = vnDate.getUTCFullYear();
  const mm = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnDate.getUTCDate()).padStart(2, '0');
  const hh = String(vnDate.getUTCHours()).padStart(2, '0');

  const rawMin = vnDate.getUTCMinutes();
  const nearestMin = MINUTES_CHOICES.reduce((prev, curr) =>
    Math.abs(Number(curr) - rawMin) < Math.abs(Number(prev) - rawMin) ? curr : prev
  );

  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    hourStr: hh,
    minuteStr: nearestMin,
  };
}

function buildPickerEmbed(session) {
  const targetTs = vnDateTimeToTimestamp(session.dateStr, session.hourStr, session.minuteStr);
  const endUnix = Math.floor(targetTs / 1000);
  const modeLabel = session.mode === 'create' ? 'TẠO BẢNG VOTE MỚI' : 'SỬA THỜI GIAN & TIÊU ĐỀ';
  const extraInfo =
    session.mode === 'edit' ? `\nID bảng vote: \`${session.targetPollId}\`` : '';

  return new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle(`📅 ${modeLabel}`)
    .setDescription(
      `Tiêu đề: **${session.title}**${extraInfo}\n` +
        `Chọn **Ngày**, **Giờ**, **Phút** ở các menu bên dưới (hoặc bấm **Sửa tiêu đề**), rồi bấm **Xác nhận**.\n\n` +
        `🕒 Thời gian kết thúc dự kiến: **<t:${endUnix}:f>** (<t:${endUnix}:R>)`
    );
}

function buildPickerComponents(session) {
  const dateChoices = getDateChoices();
  const hasDate = dateChoices.some((item) => item.value === session.dateStr);
  const finalDateChoices = hasDate
    ? dateChoices
    : [{ value: session.dateStr, label: `${session.dateStr} (Đã chọn)` }, ...dateChoices.slice(0, 24)];

  const dateMenu = new StringSelectMenuBuilder()
    .setCustomId('picker_date')
    .setPlaceholder('📅 Chọn ngày kết thúc...')
    .addOptions(
      finalDateChoices.map((d) => ({
        label: d.label,
        value: d.value,
        default: d.value === session.dateStr,
      }))
    );

  const hourOptions = Array.from({ length: 24 }, (_, idx) => {
    const h = String(idx).padStart(2, '0');
    return {
      label: `${h} giờ`,
      value: h,
      default: h === session.hourStr,
    };
  });

  const hourMenu = new StringSelectMenuBuilder()
    .setCustomId('picker_hour')
    .setPlaceholder('🕒 Chọn giờ...')
    .addOptions(hourOptions);

  const minuteMenu = new StringSelectMenuBuilder()
    .setCustomId('picker_minute')
    .setPlaceholder('⏱️ Chọn phút...')
    .addOptions(
      MINUTES_CHOICES.map((m) => ({
        label: `${m} phút`,
        value: m,
        default: m === session.minuteStr,
      }))
    );

  const titleBtn = new ButtonBuilder()
    .setCustomId('picker_edit_title')
    .setLabel('Sửa tiêu đề')
    .setStyle(ButtonStyle.Primary)
    .setEmoji('✏️');

  const confirmBtn = new ButtonBuilder()
    .setCustomId('picker_confirm')
    .setLabel('Xác nhận')
    .setStyle(ButtonStyle.Success)
    .setEmoji('✅');

  const cancelBtn = new ButtonBuilder()
    .setCustomId('picker_cancel')
    .setLabel('Hủy')
    .setStyle(ButtonStyle.Secondary)
    .setEmoji('❎');

  return [
    new ActionRowBuilder().addComponents(dateMenu),
    new ActionRowBuilder().addComponents(hourMenu),
    new ActionRowBuilder().addComponents(minuteMenu),
    new ActionRowBuilder().addComponents(titleBtn, confirmBtn, cancelBtn),
  ];
}

function splitNamesIntoChunks(userIds, userNames, maxLen = 1000) {
  if (!userIds || userIds.length === 0) return ['*Chưa có*'];

  const chunks = [];
  let current = '';

  for (const id of userIds) {
    const rawName = userNames?.get(id) || id;
    const safeName = String(rawName).replace(/([\\*_`~|])/g, '\\$1');
    const candidate = current ? `${current}, ${safeName}` : safeName;

    if (candidate.length > maxLen) {
      if (current) chunks.push(current);
      current = safeName;
    } else {
      current = candidate;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

function buildPollEmbeds(poll, guild = null, optionsPerEmbed = 3) {
  const endUnix = Math.floor(poll.endsAt / 1000);
  const statusText = poll.closed
    ? '🔒 **Đã chốt sổ vote!**'
    : `⏰ Hết hạn: <t:${endUnix}:R> (<t:${endUnix}:f>)`;

  const color = poll.closed ? 0x7f8c8d : 0xe74c3c;
  const totalVotes = OPTIONS.reduce(
    (sum, opt) => sum + (poll.buckets[opt.key]?.size || 0),
    0
  );

  const embeds = [];
  let currentEmbed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`⚔️ BANG CHIẾN: ${poll.title}`)
    .setDescription(
      `${statusText}\n*ID bảng vote: \`${poll.messageId}\`*\nChọn môn phái của bạn trong menu bên dưới.`
    );

  let currentChars =
    (currentEmbed.data.title?.length || 0) +
    (currentEmbed.data.description?.length || 0);
  let optionsInCurrentEmbed = 0;

  for (const opt of OPTIONS) {
    const icon = resolveOptionEmoji(guild, opt);
    const users = poll.buckets[opt.key] ? [...poll.buckets[opt.key]] : [];
    const chunks = splitNamesIntoChunks(users, poll.userNames, 1000);

    const optFields = chunks.map((chunkText, idx) => ({
      name:
        idx === 0
          ? `${icon.mention} ${opt.label} (${users.length})`
          : `${icon.mention} ${opt.label} (tt)`,
      value: chunkText,
      inline: true,
    }));

    const optFieldChars = optFields.reduce(
      (sum, f) => sum + f.name.length + f.value.length,
      0
    );

    const wouldExceedFields =
      (currentEmbed.data.fields?.length || 0) + optFields.length > 25;
    const wouldExceedChars = currentChars + optFieldChars > 5500;
    const wouldExceedGroup =
      optionsInCurrentEmbed > 0 && optionsInCurrentEmbed >= optionsPerEmbed;

    if (
      (wouldExceedFields || wouldExceedChars || wouldExceedGroup) &&
      embeds.length < 9
    ) {
      embeds.push(currentEmbed);
      currentEmbed = new EmbedBuilder().setColor(color);
      currentChars = 0;
      optionsInCurrentEmbed = 0;
    }

    for (const field of optFields) {
      if ((currentEmbed.data.fields?.length || 0) < 25) {
        currentEmbed.addFields(field);
        currentChars += field.name.length + field.value.length;
      }
    }
    optionsInCurrentEmbed += 1;
  }

  embeds.push(currentEmbed);

  const lastEmbed = embeds[embeds.length - 1];
  lastEmbed
    .setFooter({ text: `Tổng lượt vote: ${totalVotes}` })
    .setTimestamp();

  return embeds;
}

function buildPollComponents(disabled = false, guild = null) {
  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('select_class')
    .setPlaceholder(disabled ? 'Bảng vote đã đóng' : '⚔️ Chọn môn phái tham gia bang chiến...')
    .setDisabled(disabled)
    .addOptions(
      OPTIONS.map((opt) => {
        const icon = resolveOptionEmoji(guild, opt);
        const isSnowflakeId = typeof icon.id === 'string' && /^\d{17,20}$/.test(icon.id);

        return {
          label: opt.label,
          value: opt.key,
          emoji: isSnowflakeId ? { id: icon.id } : { name: icon.id },
        };
      })
    );

  const clearBtn = new ButtonBuilder()
    .setCustomId('clear_vote')
    .setLabel('Hủy phiếu của tôi')
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(disabled);

  return [
    new ActionRowBuilder().addComponents(selectMenu),
    new ActionRowBuilder().addComponents(clearBtn),
  ];
}

function schedulePollUpdate(poll, guild, delayMs = 2000) {
  if (pollUpdateTimers.has(poll.messageId)) return;

  const timer = setTimeout(async () => {
    pollUpdateTimers.delete(poll.messageId);
    if (poll.closed) return;

    try {
      const channel =
        client.channels.cache.get(poll.channelId) ||
        (await client.channels.fetch(poll.channelId));
      const msg =
        channel.messages.cache.get(poll.messageId) ||
        (await channel.messages.fetch(poll.messageId));
      await msg.edit({
        embeds: buildPollEmbeds(poll, guild),
      });
    } catch (err) {
      if (err?.code === 10003 || err?.code === 10008) {
        poll.closed = true;
        savePollsSnapshot();
        return;
      }
      console.error('Lỗi cập nhật bảng vote:', err);
    }
  }, delayMs);

  pollUpdateTimers.set(poll.messageId, timer);
}

function scheduleClose(poll) {
  if (poll.timer) clearTimeout(poll.timer);

  const remainingMs = poll.endsAt - Date.now();
  if (remainingMs <= 0) {
    closePoll(poll);
    return;
  }

  poll.timer = setTimeout(() => {
    closePoll(poll);
  }, remainingMs);
}

async function closePoll(poll) {
  if (poll.closed) return;
  poll.closed = true;

  if (poll.timer) clearTimeout(poll.timer);
  const pendingUpdate = pollUpdateTimers.get(poll.messageId);
  if (pendingUpdate) {
    clearTimeout(pendingUpdate);
    pollUpdateTimers.delete(poll.messageId);
  }

  try {
    const channel = await client.channels.fetch(poll.channelId);
    const guild = channel?.guild || null;
    const msg = await channel.messages.fetch(poll.messageId);
    await msg.edit({
      embeds: buildPollEmbeds(poll, guild),
      components: buildPollComponents(true, guild),
    });
    savePollsSnapshot();
  } catch (err) {
    if (err?.code === 10003 || err?.code === 10008) {
      console.warn(
        `Bỏ qua chốt sổ bảng vote ${poll.messageId}: kênh ${poll.channelId} hoặc tin nhắn không còn tồn tại.`
      );
      savePollsSnapshot();
      return;
    }
    console.error('Lỗi khi chốt vote:', err);
  }
}

const slashCommands = [
  new SlashCommandBuilder()
    .setName('taovote')
    .setDescription('Tạo bảng vote điểm danh Bang Chiến mới')
    .addStringOption((opt) =>
      opt
        .setName('tieude')
        .setDescription('Tiêu đề bảng vote (mặc định: Thương Thành)')
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName('suagio')
    .setDescription('Sửa thời gian hoặc tiêu đề bảng vote Bang Chiến')
    .addStringOption((opt) =>
      opt
        .setName('id')
        .setDescription('ID tin nhắn bảng vote cần sửa')
        .setRequired(true)
    ),
].map((cmd) => cmd.toJSON());

async function registerSlashCommands() {
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    console.log('Đang đăng ký slash commands (/) ...');
    const guildId = (process.env.GUILD_ID || '').trim();
    if (guildId) {
      await rest.put(Routes.applicationGuildCommands(client.user.id, guildId), {
        body: slashCommands,
      });
      console.log(`✅ Đã đăng ký slash commands cho server ${guildId}!`);
    } else {
      await rest.put(Routes.applicationCommands(client.user.id), {
        body: slashCommands,
      });
      console.log('✅ Đã đăng ký slash commands toàn cục!');
    }
  } catch (err) {
    console.error('Lỗi đăng ký slash commands:', err);
  }
}

client.once(Events.ClientReady, async () => {
  console.log(`Bot đã sẵn sàng: ${client.user.tag}`);
  loadPollsSnapshot();
  await registerSlashCommands();
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand()) {
    if (!isAdmin(interaction.member)) {
      return interaction.reply({
        content: '❌ Chỉ Admin mới có quyền dùng lệnh này.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (interaction.commandName === 'taovote') {
      const title = interaction.options.getString('tieude')?.trim() || 'Thương Thành';
      const defaultParts = timestampToVnParts(Date.now() + 2 * 60 * 60 * 1000);

      const session = {
        mode: 'create',
        ownerId: interaction.user.id,
        channelId: interaction.channel.id,
        title,
        targetPollId: null,
        dateStr: defaultParts.dateStr,
        hourStr: defaultParts.hourStr,
        minuteStr: defaultParts.minuteStr,
      };

      const reply = await interaction.reply({
        embeds: [buildPickerEmbed(session)],
        components: buildPickerComponents(session),
        withResponse: true,
      });

      const pickerMsgId = reply.resource?.message?.id || (await interaction.fetchReply()).id;
      timePickers.set(pickerMsgId, session);
      return;
    }

    if (interaction.commandName === 'suagio') {
      const targetId = interaction.options.getString('id').trim();
      const poll = polls.get(targetId);

      if (!poll) {
        return interaction.reply({
          content: '⚠️ Không tìm thấy bảng vote với ID này.',
          flags: MessageFlags.Ephemeral,
        });
      }
      if (poll.closed) {
        return interaction.reply({
          content: '⚠️ Bảng vote này đã chốt sổ rồi.',
          flags: MessageFlags.Ephemeral,
        });
      }

      const currentParts = timestampToVnParts(poll.endsAt);
      const session = {
        mode: 'edit',
        ownerId: interaction.user.id,
        channelId: poll.channelId,
        title: poll.title,
        targetPollId: poll.messageId,
        dateStr: currentParts.dateStr,
        hourStr: currentParts.hourStr,
        minuteStr: currentParts.minuteStr,
      };

      try {
        const dmMsg = await interaction.user.send({
          content: `📩 Bạn đang chỉnh thời gian / tiêu đề cho bảng vote **${poll.title}** trên server **${interaction.guild.name}**:`,
          embeds: [buildPickerEmbed(session)],
          components: buildPickerComponents(session),
        });

        timePickers.set(dmMsg.id, session);
        return interaction.reply({
          content: '📩 Đã gửi bảng chọn thời gian & tiêu đề qua tin nhắn riêng (DM).',
          flags: MessageFlags.Ephemeral,
        });
      } catch (err) {
        return interaction.reply({
          content: '⚠️ Không thể gửi DM cho bạn. Hãy bật **Direct Messages** trong cài đặt Discord.',
          flags: MessageFlags.Ephemeral,
        });
      }
    }
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith('picker_title_modal:')) {
    const parts = interaction.customId.split(':');
    const pickerMsgId = parts[1];
    const channelId = parts[2];
    const session = timePickers.get(pickerMsgId);

    if (!session) {
      return interaction.reply({
        content: '⚠️ Phiên chọn thời gian đã hết hạn.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (interaction.user.id !== session.ownerId) {
      return interaction.reply({
        content: '❌ Chỉ người mở bảng chọn này mới được sửa tiêu đề.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const newTitle = interaction.fields.getTextInputValue('title_input').trim();
    if (!newTitle) {
      return interaction.reply({
        content: '⚠️ Tiêu đề không được để trống.',
        flags: MessageFlags.Ephemeral,
      });
    }

    session.title = newTitle;

    try {
      let targetMsg = interaction.message;
      if (!targetMsg && channelId) {
        const ch = await client.channels.fetch(channelId);
        targetMsg = await ch.messages.fetch(pickerMsgId);
      }

      if (targetMsg) {
        await targetMsg.edit({
          embeds: [buildPickerEmbed(session)],
          components: buildPickerComponents(session),
        });
      }

      return interaction.reply({
        content: `✅ Đã đổi tiêu đề thành: **${newTitle}**`,
        flags: MessageFlags.Ephemeral,
      });
    } catch (err) {
      console.error('Lỗi cập nhật tiêu đề:', err);
      return interaction.reply({
        content: '⚠️ Đã lưu tiêu đề mới nhưng không cập nhật được giao diện bảng chọn.',
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  const msgId = interaction.message?.id;
  if (!msgId) return;

  if (timePickers.has(msgId)) {
    const session = timePickers.get(msgId);

    if (interaction.user.id !== session.ownerId) {
      return interaction.reply({
        content: '❌ Chỉ người mở bảng chọn thời gian này mới được thao tác.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (interaction.isStringSelectMenu()) {
      const selected = interaction.values[0];
      if (interaction.customId === 'picker_date') session.dateStr = selected;
      if (interaction.customId === 'picker_hour') session.hourStr = selected;
      if (interaction.customId === 'picker_minute') session.minuteStr = selected;

      await interaction.update({
        embeds: [buildPickerEmbed(session)],
        components: buildPickerComponents(session),
      });
      return;
    }

    if (interaction.isButton()) {
      if (interaction.customId === 'picker_edit_title') {
        const chId = interaction.channel?.id || session.channelId || '';
        const modal = new ModalBuilder()
          .setCustomId(`picker_title_modal:${msgId}:${chId}`)
          .setTitle('Nhập tiêu đề Bang Chiến');

        const titleInput = new TextInputBuilder()
          .setCustomId('title_input')
          .setLabel('Tiêu đề bảng vote')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('VD: Bang Chiến Thương Thành tối CN')
          .setValue(session.title)
          .setMaxLength(100)
          .setRequired(true);

        modal.addComponents(new ActionRowBuilder().addComponents(titleInput));
        await interaction.showModal(modal);
        return;
      }

      if (interaction.customId === 'picker_cancel') {
        timePickers.delete(msgId);
        await interaction.update({
          content: '❎ Đã hủy thao tác chọn thời gian.',
          embeds: [],
          components: [],
        });
        return;
      }

      if (interaction.customId === 'picker_confirm') {
        const chosenTs = vnDateTimeToTimestamp(session.dateStr, session.hourStr, session.minuteStr);

        if (chosenTs <= Date.now()) {
          return interaction.reply({
            content: '⚠️ Thời gian kết thúc phải nằm ở tương lai. Hãy chọn lại Ngày/Giờ/Phút.',
            flags: MessageFlags.Ephemeral,
          });
        }

        timePickers.delete(msgId);

        if (session.mode === 'create') {
          const poll = {
            messageId: '',
            channelId: session.channelId,
            title: session.title,
            endsAt: chosenTs,
            closed: false,
            timer: null,
            buckets: createEmptyBuckets(),
            userNames: new Map(),
          };

          const tempEmbed = new EmbedBuilder()
            .setColor(0xe74c3c)
            .setTitle(`⚔️ BANG CHIẾN: ${poll.title}`)
            .setDescription('Đang tạo bảng vote...');

          await interaction.update({
            content: '✅ Đã tạo bảng vote bên dưới.',
            embeds: [],
            components: [],
          });

          const targetChannel = interaction.channel || (await client.channels.fetch(session.channelId));
          const sentPollMsg = await targetChannel.send({
            embeds: [tempEmbed],
            components: buildPollComponents(false, interaction.guild),
          });

          poll.messageId = sentPollMsg.id;
          polls.set(sentPollMsg.id, poll);
          scheduleSaveSnapshot();

          await sentPollMsg.edit({ embeds: buildPollEmbeds(poll, interaction.guild) });
          scheduleClose(poll);
          return;
        }

        if (session.mode === 'edit') {
          const poll = polls.get(session.targetPollId);
          if (!poll || poll.closed) {
            return interaction.update({
              content: '⚠️ Bảng vote không còn tồn tại hoặc đã chốt sổ.',
              embeds: [],
              components: [],
            });
          }

          poll.title = session.title;
          poll.endsAt = chosenTs;
          scheduleClose(poll);
          scheduleSaveSnapshot();

          const targetChannel = await client.channels.fetch(poll.channelId);
          const targetGuild = targetChannel?.guild || null;
          const pollMsg = await targetChannel.messages.fetch(poll.messageId);
          await pollMsg.edit({ embeds: buildPollEmbeds(poll, targetGuild) });

          const endUnix = Math.floor(chosenTs / 1000);
          await interaction.update({
            content: `✅ Đã cập nhật tiêu đề & thời gian kết thúc cho **${poll.title}** thành **<t:${endUnix}:f>** (<t:${endUnix}:R>).`,
            embeds: [],
            components: [],
          });
        }
      }
    }
    return;
  }

  if (polls.has(msgId)) {
    const poll = polls.get(msgId);

    if (poll.closed || Date.now() >= poll.endsAt) {
      return interaction.reply({
        content: 'Bảng vote này đã hết hạn hoặc đã chốt sổ.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const userId = interaction.user.id;
    const displayName =
      interaction.member?.displayName ||
      interaction.user.globalName ||
      interaction.user.username;

    if (interaction.isStringSelectMenu() && interaction.customId === 'select_class') {
      for (const opt of OPTIONS) {
        poll.buckets[opt.key].delete(userId);
      }
      const chosenKey = interaction.values[0];
      if (poll.buckets[chosenKey]) {
        poll.buckets[chosenKey].add(userId);
      }
      if (!poll.userNames) poll.userNames = new Map();
      poll.userNames.set(userId, displayName);

      const chosenLabel = OPTIONS.find((o) => o.key === chosenKey)?.label || chosenKey;
      await interaction.reply({
        content: `✅ Đã ghi nhận bạn (**${displayName}**) chọn **${chosenLabel}**! Bảng vote sẽ tự cập nhật sau vài giây.`,
        flags: MessageFlags.Ephemeral,
      });

      schedulePollUpdate(poll, interaction.guild, 2000);
      scheduleSaveSnapshot();
      return;
    }

    if (interaction.isButton() && interaction.customId === 'clear_vote') {
      for (const opt of OPTIONS) {
        poll.buckets[opt.key].delete(userId);
      }

      await interaction.reply({
        content: '❎ Đã hủy phiếu vote của bạn!',
        flags: MessageFlags.Ephemeral,
      });

      schedulePollUpdate(poll, interaction.guild, 2000);
      scheduleSaveSnapshot();
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
