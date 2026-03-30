const express = require("express");
const router = express.Router();
const { callLLM, callLLMStream } = require("../utils/LLM");
const { translate } = require("../utils/translate");
const { getWeather } = require("../utils/weather");

// 要支持上下文，背后的原理非常简单：
// 拿一个数组来存储会话的历史记录，之后每一次会将历史会话记录一同发给大模型
/**
 * conversations = [
 *  {role: "user", content: "你是谁"},
 *  {role: "assistant", content: "大模型的回复"},
 * ]
 */
const conversations = []; // 该数组存储会话记录
// 工具函数映射表
const toolsMap = {
  translate,
  getWeather,
};

router.post("/ask", async (req, res, next) => {
  try {
    // 拿到用户的问题
    const { question = "" } = req.body;

    const functionCallPrompt = buildFunctionalCallPrompt(question);
    const functionCallResult = await callLLM(functionCallPrompt);

    // 告诉客户端这是一个 Server-Sent-Events 流（SSE）
    res.setHeader("Content-Type", "text/event-stream");
    // 禁用缓存，确保每一次获取到的是最新的内容，防止浏览器缓存 SSE 内容
    res.setHeader("Cache-Control", "no-cache");

    // functionCallResult 会有两种情况
    // 1. 无函数调用
    // 2. [{"function":"translate","args":{"input":"明天"}}]

    let finalResponse = ""; // 存储最终的回复，因为每一次回复需要更新到历史会话里面

    if (functionCallResult.trim() === "无函数调用") {
      const message = [
        ...conversations,
        {
          role: "user",
          content: question,
        },
      ];

      finalResponse = await callLLMStream(question, (chunk) => {
        res.write(`${JSON.stringify({ response: chunk })}\n`);
      });
    } else {
      try {
        // [{"function":"translate","args":{"input":"明天"}}]
        const toolCalls = JSON.parse(functionCallResult);

        const toolsResult = []; // 存储工具调用的结果

        for (const tool of toolCalls) {
          const { function: functionName, args } = tool;

          if (toolsMap[functionName]) {
            // 如果有这个工具，那就调用
            try {
              const result = await toolsMap[functionName](args); // 调用工具
              toolsResult.push({
                function: functionName,
                args,
                result,
              });
            } catch (err) {
              console.error(`${functionName}工具调用失败☹️`, err);
              toolsResult.push({
                function: functionName,
                args,
                result: `工具调用失败☹️：${err.message}`,
              });
            }
          } else {
            // 进入此分支，说明不存在这个工具
            console.error(`${functionName}工具不存在`);
            toolsResult.push({
              function: functionName,
              args,
              result: `未知工具☹️`,
            });
          }
        }

        // 上面的工具调用结束之后，toolsResult 里面就存储了工具的调用结果
        console.log("toolsResult", toolsResult);

        // 接下来需要构建一个带有工具调用结果的提示词模板
        const answerPrompt = buildAnswerPrompt(question, toolsResult);
        finalResponse = await callLLMStream(answerPrompt, (chunk) => {
          res.write(`${JSON.stringify({ response: chunk })}\n`);
        });
      } catch (error) {
        console.error(`解析工具的JSON失败☹️：${error}`);
      }
    }

    // 将这一次会话记录到历史数组里面
    conversations.push(
      { role: "user", content: question },
      { role: "assistant", content: finalResponse }
    );

    // 限制会话历史的长度，仅保留最近的 20 条消息
    // 在 ChatGPT 或者 DeepSeek 这类型的应用中，裁剪历史会话的长度前，会会对之前的会话做一个总结
    if (conversations.length > 20)
      conversations.splice(0, conversations.length - 20);

    res.end();
  } catch (error) {
    console.error("/ask", error);
    res.status(500).json({
      message: "服务器异常",
    });
  }
});

// 用户看到会话的历史记录
router.get("/history", function (req, res) {
  res.json({
    data: conversations,
  });
});

// 清空会话记录
router.post("/clear", function (req, res) {
  conversations.length = 0;
  res.json({
    message: "对话历史已经清空",
  });
});

module.exports = router;
