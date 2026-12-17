// emojis.js
module.exports = {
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
```[cite: 3, 4]

### Bước 2: Gắn `emojis.js` vào `index.js`
Đầu file `index.js` (nơi khai báo `OPTIONS` như trong ảnh bạn gửi), thêm hàm lấy emoji như sau[cite: 3]:

```javascript
const EMOJI_CONFIG = require('./emojis');

function resolveClassEmoji(client, guild, key, fallbackEmoji = '⚔️') {
  const cfg = EMOJI_CONFIG[key];
  if (!cfg) {
    return { id: fallbackEmoji, mention: fallbackEmoji };
  }

  // 1. Dùng Application Emoji ID (hiển thị xuyên suốt mọi server có bot)
  if (cfg.id) {
    const emojiName = cfg.name || key;
    return {
      id: cfg.id,
      mention: `<:${emojiName}:${cfg.id}>`,
    };
  }

  // 2. Nếu không có ID thì dò theo tên trong guild/bot cache
  if (cfg.name) {
    const found =
      guild?.emojis.cache.find((e) => e.name === cfg.name) ||
      client.emojis.cache.find((e) => e.name === cfg.name);
    if (found) {
      return { id: found.id, mention: found.toString() };
    }
  }

  // 3. Dự phòng emoji chuẩn nếu thiếu cả ID lẫn emoji custom
  const fb = cfg.fallback || fallbackEmoji;
  return { id: fb, mention: fb };
}
