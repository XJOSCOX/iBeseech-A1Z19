'use client';

import { useRef, useState } from 'react';
import { AppearanceControl } from '@/components/layout/appearance-control';
import {
  Button,
  Checkbox,
  Select,
  Switch,
  TextInput,
} from '@/components/ui/controls';
import { Dropdown, Modal } from '@/components/ui/overlays';
import { Card, DataTable, Notice, Status } from '@/components/ui/surfaces';
import { text } from '@/config/copy';

export function Preferences() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [accent, setAccent] = useState(false);
  return (
    <div className="settings-layout">
      <Card>
        <header className="panel-heading">
          <h2>{text.settings.appearance}</h2>
          <p>{text.settings.description}</p>
        </header>
        <div className="panel-content">
          <AppearanceControl id="settings-appearance" />
        </div>
      </Card>
      <Card>
        <header className="panel-heading">
          <h2>{text.settings.sample}</h2>
          <p>{text.settings.sampleDescription}</p>
        </header>
        <div className="panel-content component-preview">
          <div className="field-grid">
            <label>
              {text.settings.input}
              <TextInput placeholder={text.settings.inputPrompt} />
            </label>
            <label>
              {text.settings.select}
              <Select>
                {text.settings.options.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </Select>
            </label>
          </div>
          <Checkbox>{text.settings.checkbox}</Checkbox>
          <Switch
            checked={accent}
            onChange={(event) => setAccent(event.currentTarget.checked)}
          >
            {text.settings.switch}
          </Switch>
          <div className="sample-actions">
            <Button onClick={() => dialog.current?.showModal()}>
              {text.settings.dialog}
            </Button>
            <Dropdown label={text.settings.menu}>
              <Button
                variant="secondary"
                onClick={() => dialog.current?.showModal()}
              >
                {text.settings.dialog}
              </Button>
            </Dropdown>
          </div>
          <Notice title={text.settings.notice}>
            {text.settings.noticeBody}
          </Notice>
          <DataTable
            caption={text.settings.table}
            columns={text.settings.tableColumns}
          >
            <tr>
              <th scope="row">{text.settings.switch}</th>
              <td>
                <Status tone={accent ? 'success' : 'neutral'}>
                  {accent ? 'On' : 'Off'}
                </Status>
              </td>
            </tr>
          </DataTable>
          <Modal
            dialogRef={dialog}
            titleId="sample-dialog"
            title={text.settings.dialog}
          >
            <p>{text.settings.dialogText}</p>
          </Modal>
        </div>
      </Card>
    </div>
  );
}
