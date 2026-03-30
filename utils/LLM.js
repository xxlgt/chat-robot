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
  messages,
  callback,
  options = {
    tools: null,
  }
) => {
  const { tools } = options;
  const requestBody = {
    model: LLM_MODEL,
    messages,
    stream: true, // 统一使用流式
  };

  // 如果有工具，则添加工具
  if (tools) requestBody.tools = tools;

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

  // 流式回复
  // 拿到 Reader 对象
  const reader = response.body.getReader();
  // 创建一个 utf-8 的文字解码器
  const decoder = new TextDecoder();

  let fullResponse = ""; // 用于存储模型这一次的完整回复
  let toolCalls = []; // 该数组用于存储要调用的工具

  const prefix = "data:"; // DeepSeek 流式响应返回的前缀
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });

    // 流式处理，可能一次接收到多行，因此需要对其分割进行逐行处理
    const lines = chunk.split("\n").filter((line) => line.trim());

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
          if (delta.content) {
            // 进入此分支，说明模型返回的是文本内容
            fullResponse += delta.content; // 拼接这一次的回答 token 到完整的回复里面
            callback && callback(delta.content); // 发送给客户端
          }

          if (delta.tool_calls) {
            // 进入此分支，说明模型返回的是工具调用
            // 这里面核心就是要将需要调用的工具添加到 toolCalls 数组里面
            // 大模型返回的 tool_calls 是一个数组，因为可能涉及到调用多个工具
            for (const tool_call of delta.tool_calls) {
              // 查看工具调用是否存在
              const existingToolCall = toolCalls.find(
                (call) => call.index === tool_call.index
              );

              // 1.如果不存在，就往里添加工具调用
              if (!existingToolCall) {
                // toolCall = { index: 0, id: 'abc', function: { name: 'getWeather', arguments: '{"city":"北' } }
                // toolCall = { index: 0, id: 'abc', function: { name: 'getWeather', arguments: '{"city":"京' } }
                toolCalls.push({
                  index: tool_call.index,
                  id: tool_call.id,
                  type: tool_call.type,
                  function: {
                    name: tool_call.function?.name,
                    arguments: tool_call.function?.arguments,
                  },
                });
              }
              // 2.如果存在就需要注意流式返回的消息的参数合并
              else {
                if (tool_call.function?.name) {
                  existingToolCall.function.name = tool_call.function.name;
                }
                if (tool_call.function?.arguments) {
                  /* 
                    tool_call argument {
                    tool_call argument "   
                    tool_call argument city
                    tool_call argument "   
                    tool_call argument : 
                    tool_call argument "
                    tool_call argument 北京
                    tool_call argument "
                    tool_call argument ,
                    tool_call argument "
                    tool_call argument date
                    tool_call argument "
                    tool_call argument :
                    tool_call argument "
                    tool_call argument 今天
                    tool_call argument "
                    tool_call argument }
                  */
                  existingToolCall.function.arguments +=
                    tool_call.function.arguments; // 字符串拼接
                }
              }
            }
          }
        }
      } catch (error) {
        console.error("JSON解析失败☹️", error.message);
      }
    }
  }

  // !!! 如果需要调用工具，返回一个对象{content, tool_calls}
  // 其中 tool_calls记录了要调用哪些工具
  if (toolCalls.length > 0) {
    return { content: fullResponse, tool_calls: toolCalls };
  }

  return fullResponse;
};

/**
 * 负责将一段文件转为嵌入的向量
 * @param {string} text 接收的文本
 */
const getEmbedding = async (text) => {
  // 调用本地的模型来做向量转换
  const res = await fetch(`http://localhost:11434/api/embed`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "nomic-embed-text",
      input: text,
    }),
  });

  const result = await res.json();
  return result.embeddings[0];
};

module.exports = {
  callLLM,
  getEmbedding,
};
