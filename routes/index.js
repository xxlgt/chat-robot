const express = require("express");
const router = express.Router();
const { callLLM } = require("../utils/LLM");
const { translate } = require("../utils/translate");
const { getWeather } = require("../utils/weather");
const toolList = require("../utils/tools");
const { loadCacheEmbeddings, searchByEmbedding } = require("../utils/rag.js");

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

/** 外挂知识库的阈值 */
const RELEVANCE_THRESHOLD = 0.54;

router.post("/ask", async (req, res, next) => {
  try {
    // 拿到用户的问题
    const { question = "" } = req.body;

    // 做一个外挂知识库的准备，拿到外挂知识库的对应向量数据
    const embeddedDocs = await loadCacheEmbeddings();

    // 将用户的问题放到向量数据库中进行数据查询
    const relevantDocs = await searchByEmbedding(question, embeddedDocs);

    /* 
      !!! 注意
      不是每一次都将外挂数据库交给大模型
      只有跟外挂知识库的内容匹配度高的情况下才交给大模型
      这个时候就需要设置一个阈值跟 score 来进行匹配
    */

    let userMessage = question;
    const allDocsRelevant = relevantDocs.every(
      (item) => item.score > RELEVANCE_THRESHOLD
    );

    if (allDocsRelevant) {
      // 需要外挂知识库
      // 说明用户这一次的问题，是和外挂知识库的内容相关的
      // 需要将外挂知识库中搜索到的内容一起给大模型
      console.log(
        `✅ 知识库相关 - 所有文档得分都超过阈值 ${RELEVANCE_THRESHOLD}`
      );
      console.log(
        `   文档得分: [${relevantDocs
          .map((doc) => doc.score.toFixed(3))
          .join(", ")}]`
      );

      // 将相关的知识库内容添加到用户问题中
      const relevantContent = relevantDocs
        .filter((doc) => doc.score > RELEVANCE_THRESHOLD)
        .map((doc) => doc.content)
        .join("\n\n");

      userMessage = `参考以下资料回答问题：
  
  ${relevantContent}
  
  问题：${question}`;
    } else {
      // 不需要外挂知识库
      const failedDocs = relevantDocs.filter(
        (doc) => doc.score <= RELEVANCE_THRESHOLD
      );
      console.log(`❌ 知识库不相关 - 有${failedDocs.length}个文档得分不足`);
      console.log(
        `   文档得分: [${relevantDocs
          .map((doc) => doc.score.toFixed(3))
          .join(", ")}]`
      );
      console.log(`   阈值要求: ${RELEVANCE_THRESHOLD}`);
    }

    // 告诉客户端这是一个 Server-Sent-Events 流（SSE）
    res.setHeader("Content-Type", "text/event-stream");
    // 禁用缓存，确保每一次获取到的是最新的内容，防止浏览器缓存 SSE 内容
    res.setHeader("Cache-Control", "no-cache");

    const messages = [
      ...conversations,
      {
        role: "user",
        content: userMessage,
      },
    ];

    try {
      const response = await callLLM(
        messages,
        (chunk) => {
          res.write(`${JSON.stringify({ response: chunk })}\n`);
        },
        {
          tools: toolList,
        }
      );

      if (response.tool_calls) {
        // 表示是工具调用
        const toolResults = []; // 存储工具调用的结果

        for (const tool_call of response.tool_calls) {
          try {
            const functionName = tool_call.function?.name;
            const args = JSON.parse(tool_call.function?.arguments);
            if (toolsMap[functionName]) {
              const result = await toolsMap[functionName](args);
              toolResults.push({
                tool_call_id: tool_call.id,
                role: "tool",
                content: result,
              });
            } else {
              // 说明 toolMaps 不存在当前要调用的工具
              toolResults.push({
                role: "tool",
                tool_call_id: tool_call.id,
                content: `未知工具-${functionName}`,
              });
            }
          } catch (error) {
            console.error("工具调用失败☹️", error);
            toolResults.push({
              role: "tool",
              tool_call_id: tool_call.id,
              content: `工具调用失败☹️${error.message}`,
            });
          }
        }

        // 工具调用完毕，需要将工具调用的结果一并发送给大模型来进行处理最终结果
        messages.push(
          ...conversations,
          {
            role: "assistant",
            content: response.content,
            tool_calls: response.tool_calls,
          },
          ...toolResults // 加入了工具调用的结果
        );
        const finalResponse = await callLLM(
          messages,
          (chunk) => {
            res.write(`${JSON.stringify({ response: chunk })}\n`);
          },
          {
            tools: toolList,
          }
        );
        conversations.push(
          // 用户原始问题
          { role: "user", content: userMessage },
          // 大模型调用工具的回复
          {
            role: "tool",
            content: response.content,
            tool_calls: response.tool_calls,
          },
          // 工具调用的结果,为了之后大模型能够看到之前调用工具的历史
          ...toolResults,
          // 大模型的最终回答
          { role: "assistant", content: finalResponse }
        );
      } else {
        // 非工具调用将这一次会话记录到历史数组里面
        conversations.push(
          { role: "user", content: userMessage },
          { role: "assistant", content: response }
        );
      }
    } catch (error) {
      console.error("LLM调用失败☹️", error);
    }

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
