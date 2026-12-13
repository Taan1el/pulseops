import { StrictMode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from '../test/axe'
import { emptyWorkspace } from './status'
import { LocalStatus } from './LocalStatus'
const store=vi.hoisted(()=>({loadWorkspaceSnapshot:vi.fn(),saveWorkspace:vi.fn()}))
const importer=vi.hoisted(()=>({importStatus:vi.fn()}))
vi.mock('./workspace',()=>store); vi.mock('./importStatus',()=>importer)
beforeEach(()=>{vi.clearAllMocks();store.loadWorkspaceSnapshot.mockResolvedValue({data:emptyWorkspace(),revision:0});store.saveWorkspace.mockResolvedValue(1)})
async function ready(){render(<LocalStatus/>);await screen.findByRole('button',{name:'Add service'})}
describe('local status editor',()=>{
 it('has accessible empty workspace, service editor, and import dialog',async()=>{await ready();expect(await axe(document.body)).toHaveNoViolations();fireEvent.click(screen.getByRole('button',{name:'Add service'}));expect(await axe(document.body)).toHaveNoViolations();fireEvent.click(screen.getByRole('button',{name:'Import status JSON'}));expect(await axe(document.body)).toHaveNoViolations()})
 it('keeps focus contained throughout parsing and confirms before replacing data',async()=>{
  let finish!:(value:ReturnType<typeof emptyWorkspace>)=>void;importer.importStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));await ready();const opener=screen.getByRole('button',{name:'Import status JSON'});fireEvent.click(opener);
  fireEvent.change(screen.getByLabelText('JSON file'),{target:{files:[new File(['{}'],'status.json')]}});const dialog=screen.getByRole('dialog');fireEvent.keyDown(document,{key:'Tab'});expect(dialog).toHaveFocus();fireEvent.keyDown(document,{key:'Escape'});expect(dialog).toBeInTheDocument();
  await act(async()=>finish({...emptyWorkspace(),title:'Imported status'}));expect(store.saveWorkspace).not.toHaveBeenCalled();const confirm=screen.getByRole('button',{name:'Replace saved workspace'});expect(confirm).toHaveFocus();fireEvent.click(confirm);await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());expect(store.saveWorkspace).toHaveBeenCalledWith(expect.objectContaining({title:'Imported status'}),{expectedRevision:0});expect(opener).toHaveFocus()
 })
 it('preserves displayed state and drafts when another tab has saved',async()=>{store.saveWorkspace.mockRejectedValueOnce(new Error('Workspace changed in another tab.'));await ready();fireEvent.click(screen.getByRole('button',{name:'Add service'}));const form=screen.getByRole('form',{name:'New service'});fireEvent.change(within(form).getByLabelText('Name'),{target:{value:'Synthetic API'}});fireEvent.change(within(form).getByLabelText('Description'),{target:{value:'Synthetic description'}});fireEvent.submit(form);await screen.findByRole('alert');expect(screen.getByText('No services yet. Add one before declaring an incident.')).toBeInTheDocument();expect(within(form).getByLabelText('Name')).toHaveValue('Synthetic API')})
 it('does not replace a newer initial load with an older response',async()=>{
  let finish!:(value:unknown)=>void; store.loadWorkspaceSnapshot.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  store.loadWorkspaceSnapshot.mockResolvedValue({data:{...emptyWorkspace(),title:'Latest title'},revision:2});
  render(<StrictMode><LocalStatus/></StrictMode>); await screen.findByRole('button',{name:'Add service'});
  await act(async()=>finish({data:emptyWorkspace(),revision:0})); expect(screen.getByLabelText('Status page title')).toHaveValue('Latest title');
 })
})
