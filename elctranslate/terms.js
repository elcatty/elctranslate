// Limit prompts to terms matched in the source so unrelated terms never leave the device.
export const builtins=Object.fromEntries(Object.entries({
  "commit":"提交","commits":"提交","repository":"仓库","repositories":"仓库","pull request":"拉取请求","pull requests":"拉取请求",
  "issue":"议题","issues":"议题","insights":"洞察",
  "artificial intelligence":"人工智能","machine learning":"机器学习","deep learning":"深度学习","reinforcement learning":"强化学习",
  "representation learning":"表征学习","supervised learning":"监督学习","self-supervised learning":"自监督学习","unsupervised learning":"无监督学习","transfer learning":"迁移学习",
  "federated learning":"联邦学习","continual learning":"持续学习","contrastive learning":"对比学习","few-shot learning":"少样本学习","in-context learning":"上下文学习",
  "neural network":"神经网络","graph neural network":"图神经网络","convolutional neural network":"卷积神经网络","recurrent neural network":"循环神经网络",
  "attention mechanism":"注意力机制","multi-head attention":"多头注意力","self-attention":"自注意力","self-attention mechanism":"自注意力机制","cross-attention":"交叉注意力","Transformer":"Transformer",
  "machine learning model":"机器学习模型","training data":"训练数据","graph embedding":"图嵌入","neural machine translation":"神经机器翻译","computational overhead":"计算开销",
  "large language model":"大语言模型","language model":"语言模型","foundation model":"基础模型","vision-language model":"视觉语言模型",
  "chain of thought":"思维链","retrieval-augmented generation":"检索增强生成","knowledge distillation":"知识蒸馏","diffusion model":"扩散模型",
  "fine-tuning":"微调","pre-training":"预训练","prompt engineering":"提示工程","tokenization":"词元化","token":"词元","embedding":"嵌入","word embedding":"词嵌入",
  "positional encoding":"位置编码","hidden state":"隐藏状态","encoder":"编码器","decoder":"解码器","latent space":"潜在空间","hallucination":"幻觉",
  "feed-forward network":"前馈网络","residual connection":"残差连接","gradient descent":"梯度下降","backpropagation":"反向传播","learning rate":"学习率",
  "optimization":"优化","batch normalization":"批归一化","layer normalization":"层归一化","loss function":"损失函数","objective function":"目标函数",
  "hyperparameter":"超参数","activation function":"激活函数","cross-entropy":"交叉熵","regularization":"正则化","generalization":"泛化","overfitting":"过拟合",
  "underfitting":"欠拟合","ablation study":"消融实验","baseline":"基线","ground truth":"真实标签","benchmark":"基准测试","precision":"精确率",
  "recall":"召回率","accuracy":"准确率","false positive":"假阳性","true positive":"真阳性","F1 score":"F1 分数","dataset":"数据集","training set":"训练集",
  "test set":"测试集","validation set":"验证集","feature extraction":"特征提取","cross-validation":"交叉验证","data augmentation":"数据增强",
  "natural language processing":"自然语言处理","computer vision":"计算机视觉","image segmentation":"图像分割","object detection":"目标检测",
  "semantic segmentation":"语义分割","named entity recognition":"命名实体识别","information retrieval":"信息检索","knowledge graph":"知识图谱",
  "recommendation system":"推荐系统","recommender system":"推荐系统","inference":"推理","model compression":"模型压缩","quantization":"量化",
  "state of the art":"当前最佳水平","state-of-the-art":"当前最先进的","probability distribution":"概率分布","standard deviation":"标准差",
  "random variable":"随机变量","confidence interval":"置信区间","time complexity":"时间复杂度","space complexity":"空间复杂度",
  "dynamic programming":"动态规划","divide and conquer":"分治法","shortest path":"最短路径","directed acyclic graph":"有向无环图",
  "breadth-first search":"广度优先搜索","depth-first search":"深度优先搜索","binary search":"二分查找","hash table":"哈希表","data structure":"数据结构",
  "operating system":"操作系统","computer architecture":"计算机体系结构","kernel":"内核","thread":"线程","concurrency":"并发","parallelism":"并行性",
  "race condition":"竞态条件","deadlock":"死锁","context switch":"上下文切换","load balancing":"负载均衡","memory leak":"内存泄漏",
  "garbage collection":"垃圾回收","cache hit":"缓存命中","distributed system":"分布式系统","fault tolerance":"容错性","consistency":"一致性",
  "throughput":"吞吐量","bandwidth":"带宽","latency":"延迟","overhead":"开销","pipeline":"流水线","scalability":"可扩展性","robustness":"鲁棒性",
  "cloud computing":"云计算","edge computing":"边缘计算","internet of things":"物联网","blockchain":"区块链","virtual machine":"虚拟机",
  "source code":"源代码","open source":"开源","runtime":"运行时","compiler":"编译器","syntax tree":"语法树","type inference":"类型推断",
  "unit test":"单元测试","software engineering":"软件工程","dependency injection":"依赖注入","relational database":"关系数据库",
  "query optimization":"查询优化","database management system":"数据库管理系统","data mining":"数据挖掘","encryption":"加密",
  "public key":"公钥","private key":"私钥","digital signature":"数字签名","authentication":"身份验证","access control":"访问控制",
  "differential privacy":"差分隐私","homomorphic encryption":"同态加密","human-computer interaction":"人机交互"
}));
const common={
  'commit':'提交','commits':'提交','repository':'仓库','repositories':'仓库','pull request':'拉取请求','pull requests':'拉取请求',
  'issue':'议题','issues':'议题','insights':'洞察','code':'代码','actions':'Actions','projects':'项目',
  'security and quality':'安全与质量','wiki':'Wiki','discussions':'讨论','sponsors':'赞助者',
  'abstract':'摘要','keywords':'关键词','references':'参考文献','introduction':'引言','background':'背景','related work':'相关工作','results':'结果',
  'discussion':'讨论','methods':'方法','conclusions':'结论','conclusion':'结论','limitations':'局限性','acknowledgments':'致谢','full text':'全文',
  'view full text':'查看全文','cited references':'被引参考文献','view pdf':'查看 PDF','download pdf':'下载 PDF','read more':'阅读更多','learn more':'了解更多',
  'sign in':'登录','sign out':'退出登录','search':'搜索','search results':'搜索结果','advanced search':'高级检索','download':'下载','save':'保存',
  'share':'分享','print':'打印','copy':'复制','next':'下一页','previous':'上一页','settings':'设置','home':'首页','help':'帮助','about':'关于','more':'更多',
  'access paper':'获取论文','cite as':'引用格式','view license':'查看许可','submission history':'提交记录','view html':'查看网页版本',
  'comments':'备注','subjects':'主题','previous article':'上一篇','next article':'下一篇','publication date':'发表日期','funding':'资助信息',
  'export':'导出','edit':'编辑','close':'关闭','open':'打开','cancel':'取消','submit':'提交','authors':'作者','author':'作者','article':'文章',
  'citations':'引用','figures':'图','tables':'表','related articles':'相关文章','metrics':'指标','cite':'引用','all rights reserved':'保留所有权利'
};
const escapeKey=s=>s.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&');
let last,patterns;
export function glossary(source,user){
  if(user!==last){
    const known=new Set(Object.keys(user).map(k=>k.toLowerCase()));
    const list=Object.entries(builtins).filter(([k])=>!known.has(k.toLowerCase())).concat(Object.entries(user));
    patterns=list.sort(([a],[b])=>b.length-a.length).map(([k,v])=>({
      k,v,manual:Object.hasOwn(user,k),re:new RegExp('(?<![\\w])'+escapeKey(k)+'(?:s|es)?(?![\\w])','i')
    }));
    last=user;
  }
  const clean=source.toLowerCase().replace(/[.:：\s]+$/,'');
  const match=patterns.filter(p=>p.re.test(source)).slice(0,30);
  const exact=match.find(p=>p.k.toLowerCase()===clean);
  return {match,exact:exact?.v||(Object.hasOwn(common,clean)?common[clean]:''),manual:!!exact?.manual};
}
export function protect(text, matches, technical=false){
  const tokens=[];
  const locked=matches.filter(x=>x.manual||technical && (/[ -]/.test(x.k)||x.k==='Transformer'&&/\bTransformers?\b/.test(text)))
    .sort((a,b)=>Number(b.manual)-Number(a.manual));
  for(const x of locked){
    text=text.replace(new RegExp(x.re.source,'ig'),()=>{
      tokens.push(x.v);
      return ' LUME'+(1000+tokens.length)+' ';
    });
  }
  return {source:text,restore:value=>value.replace(/LUME\s*(\d{4})/gi,(m,n)=>tokens[+n-1001]||m).trim()};
}
export function extractLearnedTerms(sourceText, translatedText, known = {}) {
  const out = [];
  if (!sourceText || !translatedText) return out;
  const knownLower = new Set(Object.keys(known).map(k => k.toLowerCase()));
  for (const k of Object.keys(builtins)) knownLower.add(k.toLowerCase());
  const re = /([\p{Script=Han}A-Za-z0-9·-]{2,18})\s*[（(]([A-Za-z][A-Za-z0-9 -]{2,44})[）)]/gu;
  const seen = new Set();
  for (const m of translatedText.matchAll(re)) {
    let zh = m[1].replace(/^(?:的|了|和|与|或|及|中|在|对|将|把|用|为|是|基于|采用|通过|使用|提出|引入|我们|本文|一种|该|此|其|这些|那些)+/u, '').trim();
    const en = m[2].replace(/\s+/g, ' ').trim();
    const lower = en.toLowerCase();
    if (zh.length < 2 || zh.length > 14 || !/\p{Script=Han}/u.test(zh)) continue;
    if (en.length < 3 || knownLower.has(lower) || seen.has(lower)) continue;
    const srcRe = new RegExp('(?<![\\w])' + escapeKey(en) + '(?:s|es)?(?![\\w])', 'i');
    if (!srcRe.test(sourceText)) continue;
    seen.add(lower);
    out.push([en, zh]);
    if (out.length >= 8) break;
  }
  return out;
}
