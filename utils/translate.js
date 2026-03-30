/**
 * 参见的是百度翻译
 * 参见大模型文本翻译
 * @see https://fanyi-api.baidu.com/product/133
 */
const BAIDU_TRANSLATE_URL =
  "https://fanyi-api.baidu.com/ait/api/aiTextTranslate";

const APP_ID = process.env.BAIDU_APP_ID;
const API_KEY = process.env.BAIDU_API_KEY;

const translate = async ({ input, from = "auto", to = "en" }) => {
  const text = input.replace(/.*翻译.*?[：:]?\s*/, "").trim();

  // sign 鉴权的方式
  //   const salt = Date.now();
  //   const sign = crypto
  //     .createHash("md5")
  //     .update(APP_ID + text + salt + API_KEY)
  //     .digest("hex");

  const res = await fetch(BAIDU_TRANSLATE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`, // API_KEY 鉴权
    },
    body: JSON.stringify({
      q: text,
      from,
      to,
      appid: APP_ID,
      //   salt,
      //   sign,
    }),
  });

  const data = await res.json();

  if (data.trans_result?.length > 0) {
    console.log("translate - 翻译成功", data.trans_result[0].dst);
    return `翻译结果：${data.trans_result[0].dst}`;
  } else {
    return `翻译失败：${JSON.stringify(data)}`;
  }
};

module.exports = { translate };
