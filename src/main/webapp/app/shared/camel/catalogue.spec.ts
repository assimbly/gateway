import {
  CatalogueEntry,
  categoryChips,
  categoryTitle,
  closestFirst,
  commonFirst,
  essentialsFirst,
  isCommon,
  isEssential,
  roleMismatch,
  searchCatalogue,
} from './catalogue';
import { Components } from './component-type';
import { CODE_STEP_LANGUAGES } from 'app/entities/flow/editor/code-step';

const file: CatalogueEntry = { name: 'file', title: 'File', description: 'Read and write files.', label: 'file,core' };
const sftp: CatalogueEntry = { name: 'sftp', title: 'SFTP', description: 'Upload and download files to/from SFTP servers.', label: 'file' };
const kafka: CatalogueEntry = {
  name: 'kafka',
  title: 'Kafka',
  description: 'Send and receive messages to/from an Apache Kafka broker.',
  label: 'messaging',
};
const timer: CatalogueEntry = {
  name: 'timer',
  title: 'Timer',
  description: 'Generate messages in specified intervals.',
  label: 'core,scheduling',
  consumerOnly: true,
};
const log: CatalogueEntry = {
  name: 'log',
  title: 'Log',
  description: 'Prints data to the log.',
  label: 'core,monitoring',
  producerOnly: true,
};
const plain: CatalogueEntry = { name: 'custom' };

describe('Camel catalogue', () => {
  describe('category chips', () => {
    it('counts each component under every label it has, largest category first', () => {
      const { shown } = categoryChips([file, sftp, kafka, timer, log, plain], 10);

      expect(shown).toEqual([
        { label: 'core', count: 3 },
        { label: 'file', count: 2 },
        { label: 'messaging', count: 1 },
        { label: 'monitoring', count: 1 },
        { label: 'scheduling', count: 1 },
      ]);
    });

    it('names a chip in words: a capital for most labels, and its own name for an abbreviation or a Camel word', () => {
      expect(['cloud', 'messaging', 'file'].map(categoryTitle)).toEqual(['Cloud', 'Messaging', 'File']);
      expect(['ai', 'iot', 'bigdata', 'webservice'].map(categoryTitle)).toEqual(['AI', 'IoT', 'Big data', 'Web service']);
      expect(['core', 'eip'].map(categoryTitle)).toEqual(['Built-in', 'Integration patterns']);
    });

    it('puts the long tail behind More', () => {
      const { shown, more } = categoryChips([file, sftp, kafka, timer, log], 2);

      expect(shown.map(chip => chip.label)).toEqual(['core', 'file']);
      expect(more.map(chip => chip.label)).toEqual(['messaging', 'monitoring', 'scheduling']);
    });
  });

  describe('role filtering', () => {
    it('lets a component that can receive messages be a Source', () => {
      expect(roleMismatch(timer, 'consumer')).toBeNull();
      expect(roleMismatch(file, 'consumer')).toBeNull();
    });

    it('keeps a component that can only send messages out of the Source', () => {
      expect(roleMismatch(log, 'consumer')).toBe('Log can only send messages, so it can only be an Action or Sink.');
    });

    it('keeps a component that can only receive messages out of Actions and Sinks', () => {
      expect(roleMismatch(timer, 'producer')).toBe('Timer can only receive messages, so it can only be a Source.');
      expect(roleMismatch(log, 'producer')).toBeNull();
    });
  });

  describe('search', () => {
    it('finds components by title, id and description, closest match first', () => {
      expect(searchCatalogue([kafka, file, sftp], 'file').map(entry => entry.name)).toEqual(['file', 'sftp']);
      expect(searchCatalogue([kafka, file, sftp], 'Apache').map(entry => entry.name)).toEqual(['kafka']);
      expect(searchCatalogue([kafka, file, sftp], 'SFTP').map(entry => entry.name)).toEqual(['sftp']);
    });

    it('puts an exact or closest id or title on top, above components that only mention it', () => {
      const filter: CatalogueEntry = { name: 'filter', title: 'Filter', description: 'Only lets matching messages through.' };
      const ftp: CatalogueEntry = { name: 'ftp', title: 'FTP', description: 'Upload and download files to/from FTP servers.' };
      expect(searchCatalogue([sftp, filter, ftp, file], 'file').map(entry => entry.name)).toEqual(['file', 'sftp', 'ftp']);
      expect(searchCatalogue([sftp, filter, ftp, file], 'fil ').map(entry => entry.name)).toEqual(['file', 'filter', 'sftp', 'ftp']);
    });

    it('keeps entries that do not match at the end when only sorting', () => {
      expect(closestFirst([kafka, sftp, file], 'file').map(entry => entry.name)).toEqual(['file', 'sftp', 'kafka']);
    });

    it('lists everything for an empty search', () => {
      expect(searchCatalogue([kafka, file], ' ')).toEqual([kafka, file]);
    });
  });

  describe('Essentials', () => {
    const setbody: CatalogueEntry = { name: 'setbody', title: 'Set body', action: true, source: false, sink: false };
    const amazonmq: CatalogueEntry = { name: 'amazonmq', title: 'Amazon MQ', action: true, source: true, sink: true };
    const get: CatalogueEntry = { name: 'get', title: 'GET', action: true, source: true, sink: true };

    it("counts Assimbly's own Actions that work on the message, not the ones that talk to another system", () => {
      expect([setbody, amazonmq, get, file].filter(isEssential)).toEqual([setbody]);
    });

    it('lists the Essentials first and keeps the order of the rest', () => {
      expect(essentialsFirst([file, kafka, setbody])).toEqual([setbody, file, kafka]);
    });
  });

  describe('Common components', () => {
    const http: CatalogueEntry = { name: 'http', title: 'HTTP' };
    const imap: CatalogueEntry = { name: 'imap', title: 'IMAP' };
    const smtp: CatalogueEntry = { name: 'smtp', title: 'SMTP' };

    it('lists the common ones of a Source first, in their own order, and keeps the order of the rest', () => {
      expect(commonFirst([http, imap, kafka, file, sftp, timer], 'consumer')).toEqual([file, http, imap, timer, kafka, sftp]);
    });

    it('takes the common ones of the sending side for Actions and Sinks', () => {
      expect(commonFirst([http, imap, kafka, log, smtp, file, timer], 'producer')).toEqual([file, http, smtp, log, imap, kafka, timer]);
      expect(isCommon(imap, 'producer')).toBe(false);
      expect(isCommon(smtp, 'producer')).toBe(true);
    });

    it('leaves out a common name the list does not have', () => {
      expect(commonFirst([kafka, sftp, timer], 'consumer')).toEqual([timer, kafka, sftp]);
      expect(commonFirst([kafka, sftp], 'producer')).toEqual([kafka, sftp]);
    });
  });

  describe("the runtime's Kamelet steps", () => {
    interface Roles {
      source: boolean;
      action: boolean;
      essential: boolean;
    }
    const MESSAGE_ACTION: Roles = { source: false, action: true, essential: true };
    const ENDPOINT_ACTION: Roles = { source: false, action: true, essential: false };
    const SOURCE: Roles = { source: true, action: false, essential: false };
    const SOURCE_AND_ACTION: Roles = { source: true, action: true, essential: false };

    const KAMELET_STEPS: [string, Roles][] = [
      ['settenantvariable', MESSAGE_ACTION],
      ['gettenantvariable', MESSAGE_ACTION],
      ['removetenantvariable', MESSAGE_ACTION],
      ['jsontoxmlsimple', MESSAGE_ACTION],
      ['xmltojsonsimple', MESSAGE_ACTION],
      ['encoder', MESSAGE_ACTION],
      ['encrypt', MESSAGE_ACTION],
      ['decrypt', MESSAGE_ACTION],
      ['setrequestreply', MESSAGE_ACTION],
      ['setoneway', MESSAGE_ACTION],
      ['setbodyasstring', MESSAGE_ACTION],
      ['setbodybyheader', MESSAGE_ACTION],
      ['setheaderbybody', MESSAGE_ACTION],
      ['headerstopdf', MESSAGE_ACTION],
      ['jsonvalidator', MESSAGE_ACTION],
      ['xmlvalidator', MESSAGE_ACTION],
      ['simplevalidator', MESSAGE_ACTION],
      ['jactl', MESSAGE_ACTION],
      ['groovy', MESSAGE_ACTION],
      ['javascript', MESSAGE_ACTION],
      ['python', MESSAGE_ACTION],
      ['datasonnet', MESSAGE_ACTION],
      ['aggregate', MESSAGE_ACTION],
      ['repeater', SOURCE],
      ['counter', SOURCE],
      ['flowlink-async', SOURCE_AND_ACTION],
      ['googledrive', SOURCE_AND_ACTION],
      ['restopenapi', SOURCE_AND_ACTION],
      ['aws-s3', SOURCE_AND_ACTION],
      ['sftpenrich', ENDPOINT_ACTION],
      ['smbenrich', ENDPOINT_ACTION],
      ['fileenrich', ENDPOINT_ACTION],
      ['ftpenrich', ENDPOINT_ACTION],
      ['ftpsenrich', ENDPOINT_ACTION],
      ['soap', ENDPOINT_ACTION],
      ['oauth2token', MESSAGE_ACTION],
      ['queue', SOURCE_AND_ACTION],
      ['rabbitmq', SOURCE_AND_ACTION],
      ['rabbitmqenrich', ENDPOINT_ACTION],
    ];

    const catalogue = new Map<string, CatalogueEntry>(new Components().types.map(type => [type.name, type]));

    it.each(KAMELET_STEPS)('offers %s in the roles its Kamelets play', (name, roles) => {
      const entry = catalogue.get(name);

      expect(entry).toBeDefined();
      // The editor lists a Source only when producerOnly is false, and an Action or Sink only when consumerOnly is false.
      expect([entry!.producerOnly, entry!.consumerOnly]).not.toContain(undefined);
      expect({
        source: roleMismatch(entry!, 'consumer') === null,
        action: roleMismatch(entry!, 'producer') === null,
        essential: isEssential(entry!),
      }).toEqual(roles);
    });
  });

  it("keeps the runtime's failedexchange Error handler out of every list of Sources, Actions and Sinks", () => {
    const failedExchange: CatalogueEntry | undefined = new Components().types.find(type => type.name === 'failedexchange');

    expect(failedExchange?.title).toBe('Failed exchange');
    // Those lists take only the components whose producerOnly or consumerOnly is false.
    expect([failedExchange?.producerOnly, failedExchange?.consumerOnly]).not.toContain(false);
    expect(isEssential(failedExchange!)).toBe(false);
  });

  it.each(CODE_STEP_LANGUAGES)('offers %s as an Action, as the language of a code Step', language => {
    const entry: CatalogueEntry | undefined = new Components().types.find(type => type.name === language);

    expect(entry?.consumerOnly).toBe(false);
    expect(roleMismatch(entry!, 'producer')).toBeNull();
  });
});
