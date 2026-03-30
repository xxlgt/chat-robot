const LLM_ENDPOINT = process.env.LLM_ENDPOINT;
const LLM_MODEL = process.env.LLM_MODEL;
const LLM_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS);

/**
 * 一个带超时机制的 fetch 方法
 * @param {*} url 请求的地址，这里对应的是和大模型进行交互的地址
 * @param {*} options fetch 配置项
 * @param {*} timeout 超时时间
 */
const fetchWithTimeout = async (
  url,
  options = {},
  timeout = LLM_TIMEOUT_MS
) => {
  const controller = new AbortController();

  // 既然都超过 timeout 时间了，那就说明超时
  // 中止请求
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      ...options, // 将原本的 fetch 配置项展开
      signal: controller.signal, // 允许中途取消请求
    });

    clearTimeout(timeoutId);

    return response;
  } catch (err) {
    clearTimeout(timeoutId);

    // 超时的错误
    if (err.name === "AbortError") throw new Error("请求超时，请稍候重试");

    // 其它类型的错误：原样抛出
    throw err;
  }
};

const callLLM = async (
  prompt,
  callback,
  options = {
    stream: false,
  }
) => {
  const { stream } = options;
  const messages = [{ role: "user", content: prompt }];
  const requestBody = {
    model: LLM_MODEL,
    messages,
    stream, // 是否开启流式
  };

  const response = await fetchWithTimeout(`${LLM_ENDPOINT}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response?.ok) {
    throw new Error(
      `模型请求失败☹️：${response.status} : ${response.statusText}`
    );
  }

  // 接下来根据是否是流式，做不同的处理
  if (!stream) {
    // 如果进入此分支，说明采用非流式回复
    const data = await response.json();
    return data?.choices[0]?.message?.content || "";
  }

  // 流式回复
  // 拿到 Reader 对象
  const reader = response.body.getReader();
  // 创建一个 utf-8 的文字解码器
  const decoder = new TextDecoder();

  let fullResponse = ""; // 用于存储模型这一次的完整回复

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });

    // 流式处理，可能一次接收到多行，因此需要对其分割进行逐行处理
    const lines = chunk.split("\n").filter((line) => line.trim());

    const prefix = "data:"; // DeepSeek 流式响应返回的前缀
    for (const line of lines) {
      if (!line.startsWith(prefix)) continue;

      // 移除 "data:" 的前缀
      const jsonStr = line.substring(prefix.length).trim();
      if (jsonStr === "[DONE]") continue; // 跳过最后的 [DONE] 标记

      try {
        // 对二进制数据进行解码
        const data = JSON.parse(jsonStr);

        const delta = data?.choices[0]?.delta;
        if (delta) {
          fullResponse += delta.content; // 拼接这一次的回答 token 到完整的回复里面
          // 发送给客户端
          callback && callback(delta.content);
        }
      } catch (error) {
        console.error("JSON解析失败☹️", error.message);
      }
    }
  }

  return fullResponse;
};

module.exports = {
  /**
   * 非流式回复的接口
   * @param {*} prompt
   * @returns
   */
  callLLM: (prompt, callback) => callLLM(prompt, callback),

  /**
   * 流式回复接口
   * @param {*} prompt
   * @param {*} callback
   * @returns
   */
  callLLMStream: (prompt, callback) =>
    callLLM(prompt, callback, { stream: true }),
};
