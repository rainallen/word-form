import { defineConfig } from 'vitest/config'
import { viteSingleFile } from 'vite-plugin-singlefile'

// 构建产物为单个自包含 HTML（内联 JS/CSS），断网双击即开、可微信直发。
export default defineConfig({
  plugins: [viteSingleFile()],
  build: {
    target: 'es2022',
  },
  test: {
    environment: 'node', // 领域引擎零 DOM；UI 冒烟在后续票引入浏览器环境
    include: ['tests/**/*.test.ts'], // 只收本仓测试，不扫 .claude/ 等技能自带文件
  },
})
