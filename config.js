// ─────────────────────────────────────────────────────────────
//  送礼人只需要改这个文件 ✎
// ─────────────────────────────────────────────────────────────
export default {
  // 收礼人的称呼,会显示在首页。留空则不显示。
  recipient: "悦悦",
  // 署名,会显示在每张礼物卡片底部。留空则用 signature 里的默认句子。
  sender: "",
  // 礼物卡片底部的一句话
  signature: "愿每一次相遇,都像圣诞一样温柔。",

  // 预置照片:把图片放进 photos/ 文件夹,然后在这里登记。
  // 它们会像挂饰一样挂在树上,拆礼物时也会出现在卡片里。
  // 例: { src: "photos/01.jpg", caption: "第一次一起看海" }
  photos: [
    // 例: { src: "photos/01.jpg", caption: "第一次一起看海" },
    { src: "photos/img_1.JPG", caption: "晚风落叶，慢一点也没关系✨" },
    { src: "photos/img_2.JPG", caption: "封神！！！" },
    { src: "photos/img_3.JPG", caption: "大学养的挺好的" },
    { src: "photos/img_4.JPG", caption: "这也忒尊了妞" },
    { src: "photos/img_5.JPG", caption: "惬意" },
    { src: "photos/img_6.JPG", caption: "那年你刚刚大一～" },
    { src: "photos/img_7.JPG", caption: "俩魔丸" },
    { src: "photos/img_8.JPG", caption: "美丽的小姐 认识一下吗 我叫JJbao" },
    { src: "photos/img_9.JPG", caption: "毕业快乐" },
    { src: "photos/img_10.jpg", caption: "社会了我的姐" },
    { src: "photos/img_11.jpg", caption: "致敬我们热烈的青春" },
    { src: "photos/img_12.jpg", caption: "不被定义，自在闪光🦋" },
  ],

  // 树上藏的 10 份礼物。改成你自己想说的话吧。
  gifts: [
    { title: "第一颗星",   message: "今年有很多瞬间,想起来都会笑。谢谢你出现在其中的大部分。" },
    { title: "一杯热可可", message: "希望这个冬天,每一个冷的清晨,都有一杯热的东西等着你。" },
    { title: "小小的勇气", message: "你比自己以为的更厉害。新的一年,大胆一点,我在这里。" },
    { title: "一整夜好眠", message: "愿你今晚睡得很沉,梦里没有 deadline,只有雪和好运。" },
    { title: "慢下来的午后", message: "别总是赶路。允许自己什么都不做地待一会儿,也是在前进。" },
    { title: "未拆的明天", message: "明天还有很多没拆开的惊喜,先替你收好,慢慢拆。" },
    { title: "一句悄悄话", message: "有些话平时不好意思说:认识你,真好。" },
    { title: "壁炉与毛毯", message: "愿你被温柔对待,被好好爱着,像冬天里最暖的那一角。" },
    { title: "新年愿望",   message: "愿你想见的人都能见到,想做的事都有时间,想去的地方都有风景。" },
    { title: "最后一份",   message: "圣诞快乐。这棵树,送给你。" },
  ],
};
