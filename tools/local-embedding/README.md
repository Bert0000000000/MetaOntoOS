# 本地嵌入验收服务

用真实句子嵌入模型（`Xenova/all-MiniLM-L6-v2`，384 维、余弦、归一化）提供 OpenAI 兼容的
`POST /v1/embeddings`，用于在没有厂商端点时验证入库、相似度与组合检索。

**不是生产选型。** 模型从 `hf-mirror.com` 首次下载并缓存在仓库外；服务只监听 `127.0.0.1:5901`。
生产必须由使用方提供模型端点、密钥、维度与度量，再运行 `npm run ensure:knowledge-ann --prefix backend`
建立对应维度的 HNSW 索引。

```
npm install --prefix tools/local-embedding
node tools/local-embedding/server.mjs
```
