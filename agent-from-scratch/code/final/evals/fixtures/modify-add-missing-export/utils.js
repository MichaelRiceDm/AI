// utils.js —— 字符串工具函数
function slugify(text) {
  return text.trim().toLowerCase().replace(/\s+/g, "-");
}

module.exports = {}; // bug：忘记导出 slugify
