import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'

beforeEach(() => { localStorage.clear() })

describe('SuperAI workbench', () => {
  it('toggles all primary copy between Chinese and English', () => {
    render(<App />)
    expect(screen.getByRole('button', { name: '运行演示任务' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '切换到英文' }))
    expect(screen.getByRole('button', { name: 'Run demo job' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'New conversion' })).toBeInTheDocument()
  })

  it('switches output studio views with accessible tabs', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('tab', { name: /爆款卡片/ }))
    expect(screen.getByRole('tab', { name: /爆款卡片/ })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: /思维导图/ }))
    expect(screen.getByRole('tab', { name: /思维导图/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('runs a demo job through completion and shows its output', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '运行演示任务' }))
    expect(screen.getByText(/正在运行/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('已完成')).toBeInTheDocument(), { timeout: 7000 })
    expect(screen.getByText('预览内容')).toBeInTheDocument()
    expect(screen.getAllByText(/从 0 到 1 搭建 AI 工作流/).length).toBeGreaterThan(0)
  })

  it('opens the shortcuts palette with Ctrl+K and opens the batch queue', () => {
    render(<App />)
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(screen.getByRole('dialog', { name: '快捷键与命令面板' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /提交批量队列/ }))
    expect(screen.getByRole('dialog', { name: '批量队列' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '加入批量队列' }))
    expect(screen.getByText('批量队列为空')).toBeInTheDocument()
  })

  it('closes the command palette with Escape', () => {
    render(<App />)
    fireEvent.keyDown(window, { key: '?' })
    expect(screen.getByRole('dialog', { name: '快捷键与命令面板' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '快捷键与命令面板' })).not.toBeInTheDocument()
  })

  it('opens Settings, keeps all defaults empty, closes on Escape, and saves values', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect(screen.getByRole('dialog', { name: '连接与偏好设置' })).toBeInTheDocument()
    const baseUrl = screen.getByPlaceholderText('https://api.example.com/v1')
    expect(baseUrl).toHaveValue('')
    fireEvent.change(baseUrl, { target: { value: 'https://example.test/v1' } })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.change(screen.getByPlaceholderText('https://api.example.com/v1'), { target: { value: 'https://example.test/v1' } })
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect(screen.getByPlaceholderText('https://api.example.com/v1')).toHaveValue('https://example.test/v1')
  })
})
