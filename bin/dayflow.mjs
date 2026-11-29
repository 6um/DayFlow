#!/usr/bin/env node
import { executeDayflow } from "../server/dayflow-service.mjs";
const [cmd, ...args] = process.argv.slice(2);
const help = `DayFlow • JSON CLI
list [kind] [text]       读取活动记录，按类型、名称、标签或地点筛选
progress [project-id]    按项目统计叶子任务的完成数
agenda YYYY-MM-DD        查看指定日期的时间块
idea <text>              快速记想法
create '<data JSON>'     新建 task/project/idea/block/view
update ID REV '<patch>'  更新指定版本的记录
archive ID REV           归档指定版本
apply <file|->           提交一组 {id,expected,data}，新建时 expected=0
quick <text>             一句话创建任务，支持日期、时长、优先级与标签
complete ID REV          完成任务或顺延重复任务
history | undo CHANGE    查询记录或撤销
backup | restore FILE    导出活动记录，或恢复到空工作区
云端设置 DAYFLOW_URL、DAYFLOW_ANON_KEY、DAYFLOW_ACCESS_TOKEN，
或用 DAYFLOW_EMAIL、DAYFLOW_PASSWORD 登录。默认使用本机 5173 端口。`;
if (!cmd || ["help", "--help", "-h"].includes(cmd)) {
  console.log(help);
} else {
  executeDayflow(cmd, args).then(
    (result) => console.log(JSON.stringify(result, null, 2)),
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
