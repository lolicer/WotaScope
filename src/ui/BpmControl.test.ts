// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import BpmControl from './BpmControl.vue'

describe('每路 BPM 角标', () => {
  it('未知读数可以输入，回车后只提交一次', async () => {
    const wrapper = mount(BpmControl, { props: { master: false, bpm: null } })
    expect(wrapper.get('button.number').text()).toContain('—')
    await wrapper.get('button.number').trigger('click')
    const input = wrapper.get('input')
    await input.setValue('80.25')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('change')).toEqual([[80.25]])
    expect(wrapper.find('input').exists()).toBe(false)
  })
  it('取消编辑与失焦时保留精确估计值，拒绝空值、负数和无效字符', async () => {
    const wrapper = mount(BpmControl, { props: { master: true, bpm: 160.0415 } })
    await wrapper.get('button.number').trigger('click')
    await wrapper.get('input').setValue('199')
    await wrapper.get('input').trigger('keydown', { key: 'Escape' })
    for (const value of ['', '  ', '-20', '0', '1e99', 'abc', '160.04']) {
      await wrapper.get('button.number').trigger('click')
      await wrapper.get('input').setValue(value)
      await wrapper.get('input').trigger('blur')
    }
    expect(wrapper.emitted('change')).toBeUndefined()
  })
  it('异步读数不覆盖正在编辑的值，且主从选择独立', async () => {
    const wrapper = mount(BpmControl, { props: { master: false, bpm: 152 } })
    await wrapper.get('button.number').trigger('click')
    await wrapper.get('input').setValue('160')
    await wrapper.setProps({ bpm: 140 })
    expect(wrapper.get('input').element.value).toBe('160')
    await wrapper.get('input').trigger('blur')
    expect(wrapper.emitted('change')).toEqual([[160]])
    await wrapper.get('[aria-label="设为 Master"]').trigger('click')
    expect(wrapper.emitted('master')).toHaveLength(1)
  })
})
