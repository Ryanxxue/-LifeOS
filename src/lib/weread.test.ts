import { describe, expect, it } from "vitest";
import { parseHighlights, parseShelf } from "@/lib/weread";

describe("微信读书划线解析", () => {
  it("识别书名、作者、章节和划线", () => {
    const raw = `《深度工作》 卡尔·纽波特
第一章 忙碌
忙碌并不等于高产。
注意力是稀缺资源。

第二章 专注
专注需要训练。
——摘自《深度工作》`;
    const r = parseHighlights(raw);
    expect(r.title).toBe("深度工作");
    expect(r.author).toContain("卡尔·纽波特");
    expect(r.notes.length).toBe(3);
    expect(r.notes[0].chapter).toBe("第一章 忙碌");
    expect(r.notes[2].chapter).toBe("第二章 专注");
  });

  it("过滤微信读书的噪声行", () => {
    const raw = `来自微信读书
第 12 页
这是一条有效的划线内容，应该被保留。
位置 1203
—— 摘自《某书》`;
    const r = parseHighlights(raw);
    expect(r.notes.map((n) => n.text)).toEqual(["这是一条有效的划线内容，应该被保留。"]);
    expect(r.title).toBe("某书");
  });

  it("没有书名时用未命名书籍兜底", () => {
    const r = parseHighlights("这是一条普通划线，没有书名信息。");
    expect(r.title).toBe("未命名书籍");
    expect(r.notes.length).toBe(1);
  });

  it("超长行按句号拆开", () => {
    const sentence = "这是一句足够长的测试文本。".repeat(30);
    const r = parseHighlights(sentence);
    expect(r.notes.length).toBeGreaterThan(1);
  });
});

describe("微信读书书架解析", () => {
  it("解析嵌套 JSON 数组", () => {
    const raw = JSON.stringify({
      data: {
        books: [
          { bookInfo: { title: "A", author: "x", bookId: "1" }, progress: 30 },
          { bookInfo: { title: "B", author: "y", bookId: "2" }, progress: 100 },
        ],
      },
    });
    const rows = parseShelf(raw);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ title: "A", status: "reading", progress: 30 });
    expect(rows[1].status).toBe("done");
  });

  it("从文本里夹带的 JSON 片段解析并去重", () => {
    const raw = `书架如下：
[{"title":"三体","author":"刘慈欣","bookId":"santi","progress":12},
 {"title":"三体","bookId":"santi","progress":12}]`;
    const rows = parseShelf(raw);
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("三体");
  });

  it("空响应返回空数组", () => {
    expect(parseShelf("")).toEqual([]);
    expect(parseShelf("没有 JSON")).toEqual([]);
  });
});
