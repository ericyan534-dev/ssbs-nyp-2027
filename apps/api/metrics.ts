import { one, rows, type Store } from "./db.ts";

export const issuedValueFen = "coalesce(sum(sales_fen),0)";

type Metric = {
  domain: string;
  key: string;
  label: string;
  value: number | string | null;
  unit: string;
  source: string;
};
export async function eventMetrics(db: Store): Promise<Metric[]> {
  const metrics: Metric[] = [];
  const add = (
    domain: string,
    key: string,
    label: string,
    value: any,
    unit: string,
    source: string,
  ) => {
    const number = value == null ? null : Number(value);
    metrics.push({
      domain,
      key,
      label,
      value:
        number === null
          ? null
          : Number.isFinite(number)
            ? Math.round(number * 100) / 100
            : String(value),
      unit,
      source,
    });
  };
  const sale = await one(
    db,
    `SELECT ${issuedValueFen}/100.0 AS income, count(*) AS orders,count(*) FILTER(WHERE status='ENTRIES_ISSUED') AS issued,
    count(DISTINCT user_id) FILTER(WHERE status='ENTRIES_ISSUED') buyers,
    coalesce(sum(fen) FILTER(WHERE paid IS NOT NULL),0)/100.0 gross,
    coalesce(sum(fen) FILTER(WHERE status='REFUNDED'),0)/100.0 refunded,
    count(*) FILTER(WHERE status='REVIEW_REQUIRED') review, count(*) FILTER(WHERE status='AWAITING_PAYMENT') pending,
    percentile_cont(.5) WITHIN GROUP(ORDER BY greatest(0,paid-created)/1000.0) FILTER(WHERE status='ENTRIES_ISSUED' AND paid IS NOT NULL) purchase_seconds FROM ticket_sales_report`,
  );
  const count = await one(
    db,
    "SELECT count(*) AS issued,count(*) FILTER(WHERE eligible) AS valid,count(*) FILTER(WHERE NOT eligible) AS voided FROM entries",
  );
  const net = Number(sale.gross) - Number(sale.refunded);
  add("销售", "net_income", "净收入", sale.income, "元", "已出票订单按有效号码占比计入，逐单四舍五入到分");
  add("销售", "gross", "支付总额", sale.gross, "元", "已确认支付的订单金额");
  add("销售", "net", "净收款", net, "元", "实收金额减已完成退款");
  add("销售", "refunds", "已退款", sale.refunded, "元", "已完成退款的订单金额");
  add(
    "销售",
    "buyers",
    "购票人数",
    sale.buyers,
    "人",
    "已出票订单的用户去重",
  );
  add(
    "销售",
    "orders_per_buyer",
    "每位购票人的订单数",
    Number(sale.buyers) ? Number(sale.issued) / Number(sale.buyers) : null,
    "单",
    "已出票订单 / 购票人数",
  );
  add(
    "销售",
    "avg_spend",
    "人均订单金额",
    Number(sale.buyers) ? Number(sale.income) / Number(sale.buyers) : null,
    "元",
    "净收入 / 购票人数",
  );
  add(
    "销售",
    "order_conversion",
    "订单出票率",
    Number(sale.orders)
      ? (100 * Number(sale.issued)) / Number(sale.orders)
      : null,
    "%",
    "已出票订单 / 已创建订单",
  );
  add(
    "销售",
    "pending",
    "待付款",
    sale.pending,
    "单",
    "订单状态 AWAITING_PAYMENT",
  );
  add(
    "销售",
    "review",
    "待处理支付差异",
    sale.review,
    "单",
    "订单状态 REVIEW_REQUIRED",
  );
  add("抽奖券", "issued", "累计出票", count.issued, "张", "原始不可变号码行数");
  add(
    "抽奖券",
    "voided",
    "已作废",
    count.voided,
    "张",
    "已停用的号码，包括退款所停用的号码",
  );
  add(
    "抽奖券",
    "eligible",
    "有效号码",
    count.valid,
    "张",
    "当前 eligible=true 的号码",
  );
  add(
    "抽奖券",
    "tickets_per_buyer",
    "人均有效号码",
    Number(sale.buyers) ? Number(count.valid) / Number(sale.buyers) : null,
    "张",
    "有效号码 / 购票人数",
  );
  add(
    "抽奖券",
    "median_purchase",
    "下单至结算中位时间",
    sale.purchase_seconds,
    "秒",
    "已出票订单的支付与创建时间差",
  );
  add(
    "抽奖券",
    "duplicate_callback",
    "已去重支付回调",
    (
      await one(
        db,
        "SELECT value FROM event_counters WHERE key='duplicate_callback'",
      )
    )?.value || 0,
    "次",
    "验签后命中相同交易的重复结算",
  );
  const event = await one(db, "SELECT phase,draw FROM event"),
    prize = await one(
      db,
      `SELECT count(*) AS total,count(revealed) released,count(redeemed) claimed,
    count(*) FILTER(WHERE mode='POST_EVENT' AND revealed IS NULL) AS embargoed,
    sum(value_fen)/100.0 AS budget,percentile_cont(.5) WITHIN GROUP(ORDER BY (redeemed-revealed)/60000.0) FILTER(WHERE redeemed IS NOT NULL) AS claim_minutes FROM slots`,
    );
  add(
    "奖项",
    "slot_count",
    "奖项总数",
    prize.total,
    "项",
    "锁定或草稿奖项席位",
  );
  add(
    "奖项",
    "budget",
    "已登记的奖品价值",
    prize.budget,
    "元",
    "各奖项已填写的估值之和",
  );
  add(
    "奖项",
    "unpublished",
    "待公示特别奖",
    prize.embargoed,
    "项",
    "未正式公布的 POST_EVENT 奖项",
  );
  add(
    "奖项",
    "odds",
    "每张有效券中奖率",
    event.draw?.total ? (100 * Number(prize.total)) / event.draw.total : null,
    "%",
    "冻结奖项数 / 冻结号码数",
  );
  add(
    "奖项",
    "manifest_size",
    "冻结号码数",
    event.draw?.total,
    "张",
    "已公开的冻结承诺",
  );
  add(
    "奖项",
    "beacon_round",
    "已验证信标轮次",
    event.draw?.beacon?.round,
    "轮",
    "已完成验签的 Quicknet 信标",
  );
  for (const row of await rows(
    db,
    "SELECT tier,sum(value_fen)/100.0 AS amount FROM slots GROUP BY tier ORDER BY tier",
  ))
    add(
      "奖项",
      "value_" + row.tier,
      row.tier + " 奖品价值",
      row.amount,
      "元",
      "该奖项等级已登记的估值",
    );
  add(
    "领取",
    "unclaimed",
    "已揭晓待领取",
    Number(prize.released) - Number(prize.claimed),
    "项",
    "已揭晓奖项减核销奖项",
  );
  add(
    "领取",
    "rate",
    "已揭晓奖品领取率",
    Number(prize.released)
      ? (100 * Number(prize.claimed)) / Number(prize.released)
      : null,
    "%",
    "已核销 / 已揭晓",
  );
  add(
    "领取",
    "median_claim",
    "领取耗时中位数",
    prize.claim_minutes,
    "分钟",
    "核销时间减去揭晓时间",
  );
  const actions = Object.fromEntries(
    (
      await rows(db, "SELECT action,count(*) AS n FROM audit GROUP BY action")
    ).map((row) => [row.action, Number(row.n)]),
  );
  add(
    "领取",
    "invalid_scans",
    "无效或重复核销",
    actions["claim.rejected"] || 0,
    "次",
    "被拒绝的核销审计记录",
  );
  add(
    "领取",
    "pending_exceptions",
    "待审批领取或库存调整",
    (
      await one(
        db,
        "SELECT count(*) AS n FROM claim_adjustments WHERE status='PENDING'",
      )
    ).n,
    "项",
    "尚待另一名管理员审批的申请",
  );
  const joined = await rows(
    db,
    "SELECT detail->>'role' AS role,count(DISTINCT actor) AS people FROM venue_journal WHERE type='participant.joined' GROUP BY 1",
  );
  for (const role of ["guest", "student"])
    add(
      "现场",
      "joined_" + role,
      role === "guest" ? "访客参与人数" : "已验证学生参与人数",
      joined.find((row) => row.role === role)?.people || 0,
      "人",
      "现场日志按参与者编号去重",
    );
  const activity = Object.fromEntries(
    (
      await rows(
        db,
        "SELECT type,count(*) AS n FROM venue_journal GROUP BY type",
      )
    ).map((row) => [row.type, Number(row.n)]),
  );
  for (const [key, label] of [
    ["round.started", "已开始节目"],
    ["stage.finish", "已结束节目"],
    ["vote.accepted", "已接受答案修订"],
    ["danmu.submitted", "已提交留言"],
    ["danmu.approved", "已批准留言"],
    ["danmu.rejected", "已拒绝留言"],
    ["danmu.blocked", "已封禁参与者"],
    ["danmu.displayed", "已批准展示"],
    ["system.connection_degraded", "上游连接中断"],
  ])
    add("现场", key, label, activity[key] || 0, "次", "同步完成的现场顺序日志");
  const geo = await one(
    db,
    `WITH final AS (SELECT DISTINCT ON (detail->>'id',actor) detail FROM venue_journal
    WHERE type='vote.accepted' AND detail->>'mode'='geo'
    AND detail->>'id' IN (SELECT detail->>'id' FROM venue_journal WHERE type='round.result_revealed')
    ORDER BY detail->>'id',actor,seq DESC)
    SELECT count(*) AS n,avg((detail->>'distance')::float8) AS mean,
    percentile_cont(.5) WITHIN GROUP(ORDER BY (detail->>'distance')::float8) AS median,
    count(*) FILTER(WHERE (detail->>'score')::int<1000) AS bin0,
    count(*) FILTER(WHERE (detail->>'score')::int BETWEEN 1000 AND 1999) AS bin1,
    count(*) FILTER(WHERE (detail->>'score')::int BETWEEN 2000 AND 2999) AS bin2,
    count(*) FILTER(WHERE (detail->>'score')::int BETWEEN 3000 AND 3999) AS bin3,
    count(*) FILTER(WHERE (detail->>'score')::int BETWEEN 4000 AND 5000) AS bin4 FROM final`,
  );
  add(
    "现场",
    "geo_distance_mean",
    "地图平均偏差",
    geo.mean,
    "米",
    "已揭晓地图轮次，每位参与者最后一次已接受的落点",
  );
  add(
    "现场",
    "geo_distance_median",
    "地图偏差中位数",
    geo.median,
    "米",
    "已揭晓地图轮次，每位参与者最后一次已接受的落点",
  );
  for (let bin = 0; bin < 5; bin++)
    add(
      "现场",
      "geo_score_" + bin,
      "地图得分 " +
        1000 * bin +
        "–" +
        (bin === 4 ? 5000 : 1000 * (bin + 1) - 1),
      geo["bin" + bin],
      "人次",
      "每个已揭晓地图轮次的最终分数",
    );
  const daily = await rows(
    db,
    "SELECT floor(coalesce(paid,created)/86400000) AS day,sum(sales_fen)/100.0 AS amount FROM ticket_sales_report WHERE status='ENTRIES_ISSUED' GROUP BY 1 ORDER BY 1 DESC LIMIT 31",
  );
  for (const row of daily) {
    const date = new Date(Number(row.day) * 86400000)
      .toISOString()
      .slice(0, 10);
    add(
      "销售",
      "income_" + date,
      date + " 净收入",
      row.amount,
      "元",
      "按订单完成日期（UTC）统计的净收入",
    );
  }
  const throughput = await rows(
    db,
    "SELECT actor,count(*) AS n FROM audit WHERE action='claim.redeemed' GROUP BY actor ORDER BY 2 DESC",
  );
  for (const row of throughput)
    add(
      "领取",
      "staff_" + row.actor,
      "核销员 " + row.actor.slice(0, 8),
      row.n,
      "项",
      "按负责工作人员审计编号统计成功核销",
    );
  const reported = await one(
    db,
    "SELECT count(*) AS n FROM venue_journal WHERE type='stage.report'",
  );
  add(
    "现场",
    "danmu_reported",
    "已举报留言",
    reported.n,
    "条",
    "审核人员明确标记的留言",
  );
  const moderation = await one(
    db,
    `SELECT percentile_cont(.5) WITHIN GROUP(ORDER BY (decision.at-submission.at)/1000.0) AS seconds
    FROM venue_journal submission JOIN venue_journal decision ON decision.detail->>'id'=submission.detail->>'id'
    WHERE submission.type='danmu.submitted' AND decision.type IN ('danmu.approved','danmu.rejected','danmu.blocked')`,
  );
  add(
    "现场",
    "moderation_seconds",
    "审核用时中位数",
    moderation.seconds,
    "秒",
    "已处理留言从提交到审核的时间",
  );
  const report = (
    await one(
      db,
      "SELECT detail FROM venue_journal WHERE type='system.venue_metrics' ORDER BY seq DESC LIMIT 1",
    )
  )?.detail;
  for (const [key, label, unit] of [
    ["connectedStreams", "当前现场连接", "条"],
    ["reconnects", "SSE 续接", "次"],
    ["submissions", "收到提交请求", "次"],
    ["accepted", "成功响应请求", "次"],
    ["ackP50", "提交响应 P50", "毫秒"],
    ["ackP95", "提交响应 P95", "毫秒"],
    ["ackP99", "提交响应 P99", "毫秒"],
    ["stageFps", "投影帧率中位数", "fps"],
    ["stageDelayP95", "投影切换延迟 P95", "毫秒"],
  ])
    add("运行", key, label, report?.[key], unit, "最近现场遥测；无样本时留空");
  const mail = await one(
    db,
    "SELECT count(*) total,count(delivered) accepted,count(*) FILTER(WHERE delivered IS NULL AND stopped_at IS NULL) pending,count(*) FILTER(WHERE attempts>1) retried,count(*) FILTER(WHERE failure IS NOT NULL AND delivered IS NULL) failed,count(*) FILTER(WHERE template_kind='winner' AND delivered IS NOT NULL) wins FROM outbox",
  );
  for (const [key, label] of [
    ["total", "已登记邮件"],
    ["accepted", "服务商已接受"],
    ["pending", "等待投递"],
    ["retried", "曾重试邮件"],
    ["failed", "最近投递失败"],
    ["wins", "中奖通知已接受"],
  ])
    add("邮件", key, label, mail[key], "封", "持久投递队列及服务商确认");
  for (const [key, label] of [
    ["staff.login_failed", "工作人员密码验证失败"],
    ["staff.mfa_failed", "二步验证失败"],
    ["staff.new_device", "新设备或网络登录"],
    ["staff.created", "工作人员创建"],
    ["staff.revoked", "工作人员撤销"],
    ["approval.requested", "双人审批申请"],
  ])
    add(
      "审计",
      key,
      label,
      actions[key] || 0,
      "次",
      "带时间与操作者的审计记录",
    );
  return metrics;
}
