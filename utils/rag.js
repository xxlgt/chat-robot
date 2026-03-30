const fs = require("fs");
const path = require("path");
const { PDFParse } = require("pdf-parse");
const { getEmbedding } = require("./LLM.js");

// 在 JSON 文件中存储转换后的向量数据
// 在企业开发中，是将转换结果存储到向量数据库
const EMBEDDINGS_PATH = path.resolve(__dirname, "../embeddings.json");

/**
 * 将外挂知识库生成对应的向量
 */
const generateEmbeddings = async () => {
  // 1.加载外挂数据库
  const parser = new PDFParse({
    url: path.resolve(__dirname, "../public/香蕉手机参数配置.pdf"),
  });

  const result = await parser.getText();

  // 2.对外挂知识库中的文档进行切割
  const paragraphs = result.text
    .split(/\n\s*\n/) // \n 表示换行符 \s* 表示任意空白字符
    .map((content, index) => ({
      id: `chunk-${index}`,
      content,
    }))
    .filter((item) => item.content.length > 20);

  // 3.将每一块转换为向量
  const withEmbedding = await Promise.all(
    paragraphs.map(async (item) => {
      // 获取每一块的向量
      const embedding = await getEmbedding(item.content);
      return {
        ...item,
        embedding,
      };
    })
  );

  // 4.存储到向量数据库中
  await fs.promises.writeFile(
    EMBEDDINGS_PATH,
    JSON.stringify(withEmbedding, null, 2),
    "utf-8"
  );

  return withEmbedding;
};

// 加载已经生成好的向量数据库
const loadCacheEmbeddings = async () => {
  if (fs.existsSync(EMBEDDINGS_PATH)) {
    // 读取生成过后的向量数据
    const raw = await fs.promises.readFile(EMBEDDINGS_PATH, "utf-8");
    return JSON.parse(raw);
  } else {
    // 还没有生成对应向量数据
    return await generateEmbeddings();
  }
};

/**
 * 余弦相似度计算
 * @param {*} vecA 向量A
 * @param {*} vecB 向量B
 * @returns -1 ~ 1
 * @description
 * dot(a, b) = a1 * b1 + a2 * b2 + ... + an * bn
 * norm(a) = sqrt(a1^2 + a2^2 + ... + an^2)
 * cos = dot(a, b) / (norm(a) * norm(b))
 */
function cosineSimilarity(vecA, vecB) {
  // 1. 计算两个向量的点积（dot product）
  const dot = vecA.reduce((sum, val, i) => sum + val * vecB[i], 0);

  // 2. 计算vecA的模长（norm）：各元素平方和的平方根
  const normA = Math.sqrt(vecA.reduce((sum, val) => sum + val * val, 0));

  // 3. 计算vecB的模长
  const normB = Math.sqrt(vecB.reduce((sum, val) => sum + val * val, 0));

  // 4. 余弦相似度核心计算：点积 / (模长A × 模长B)
  return dot / (normA * normB);
}

/**
 * 通过向量搜索
 * @param {string} query 用户问题
 * @param {string} embeddedDocs 外挂的语料库，已经转换为了向量的形式
 * @param {number} topK 匹配结果的前 K 条数据
 * @returns
 */
const searchByEmbedding = async (query, embeddedDocs, topK = 3) => {
  // 1.将用户的问题也转换为向量的形式
  const queryEmbeddings = await getEmbedding(query);

  // 2.计算相似度
  const similarities = embeddedDocs.map((chunk) => {
    //
    const score = cosineSimilarity(queryEmbeddings, chunk.embedding);
    return {
      ...chunk,
      score,
    };
  });

  // 3.返回匹配结果的前 K 条数据
  return similarities.sort((a, b) => b.score - a.score).slice(0, topK);
};

module.exports = {
  loadCacheEmbeddings,
  searchByEmbedding,
};
