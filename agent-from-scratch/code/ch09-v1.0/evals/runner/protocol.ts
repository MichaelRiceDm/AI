// evals/runner/protocol.ts —— 父子进程之间的通信约定（第 09 章新增）
//
// 只放常量，不放任何会在 import 时执行的代码——这是从一次真实踩到的坑里
// 抽出来的教训：run.ts 曾经直接从 task-runner.ts 里 import 这个常量，而
// task-runner.ts 文件末尾有一句顶层的 void main()。ES 模块的顶层代码在
// import 时就会执行，这意味着 run.ts 每 spawn 一个子进程跑一次任务，
// 自己进程内又会因为这一行 import 把同一个任务在本进程里悄悄再跑一次——
// 表现出来就是：同一个任务真实调用了两次模型、花了两份钱，父进程的终端上
// 还会混进子进程「自己」不该有的调试输出。拆成这个不含副作用的独立文件，
// 从根上避免「import 一个常量却意外执行了一整个程序」这类事故。

export const RESULT_MARKER = "###EVAL_RESULT###";
